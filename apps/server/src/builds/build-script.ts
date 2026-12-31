export const IMAGE_PORT = 8080;
export const CACHE_PARTS = 8;
export const CACHE_BUILDER = "folium";
export const CACHE_VOLUME = `buildx_buildkit_${CACHE_BUILDER}0_state`;

export const buildScript = `
set -Eeuo pipefail
trap 'echo "Failed: $BASH_COMMAND"' ERR
version=v0.46.2
release=$version-folium.1
archive=railpack-$release-x86_64-unknown-linux-musl.tar.gz
cd /tmp
curl -fsSLO "https://github.com/foliumhq/railpack/releases/download/$release/$archive"
echo "6c325e9613579e337fbf45d07dafaf23bafff485a1800a2e5fd49393d2bf61f5  $archive" | sha256sum -c --quiet -
mkdir ~/bin ~/image
tar xzf "$archive" -C ~/bin railpack

git init -q ~/app
cd ~/app
if [ -n "$CLONE_TOKEN" ]; then
	git -c credential.helper='!f() { echo username=x-access-token; echo "password=$CLONE_TOKEN"; }; f' \\
		fetch -q --depth 1 "https://github.com/$REPO" "$SHA"
	curl -fsS --retry 3 -X DELETE -H @- https://api.github.com/installation/token <<<"Authorization: Bearer $CLONE_TOKEN"
else
	git fetch -q --depth 1 "https://github.com/$REPO" "$SHA"
fi
unset CLONE_TOKEN
git checkout -q FETCH_HEAD
echo "Cloned $REPO at \${SHA:0:7}"
if [ ! -d "./$DIRECTORY" ]; then
	echo "Failed: there’s no $DIRECTORY folder in this commit"
	exit 1
fi
cd "./$DIRECTORY"

unpack_cache() {
	mkdir ~/cache
	docker volume create ${CACHE_VOLUME} >/dev/null
	paste -d ' ' <(printf -- '-o %s\\n' ~/cache/{1..${CACHE_PARTS}}) <(echo "$CACHE_DOWNLOADS") |
		xargs curl -fsS --parallel --fail-early --max-time 60 2>/dev/null &&
		cat ~/cache/* | zstd -dcq 2>/dev/null |
		sudo tar --xattrs --xattrs-include='*' --numeric-owner -xpf - \\
			-C /var/lib/docker/volumes/${CACHE_VOLUME}/_data 2>/dev/null
}
if [ -n "$SAVES_CACHE" ]; then
	touch ~/cache-started
	if [ -n "$CACHE_DOWNLOADS" ]; then
		if unpack_cache; then
			echo "Reusing the cache of the last build"
		else
			docker volume rm ${CACHE_VOLUME} >/dev/null
		fi
		rm -r ~/cache
	fi
	docker buildx create --name ${CACHE_BUILDER} --driver docker-container --use --bootstrap >/dev/null 2>&1 ||
		docker buildx use default
fi
unset CACHE_DOWNLOADS

build() {
	if docker buildx build --progress plain "$@" \\
		--output "type=docker,name=$TAG,dest=$HOME/image/image.tar,compression=gzip,compression-level=1" . 2>&1 |
		sed -uE 's/^#[0-9]+ ([0-9.]+ )?//; /^$/d' | tee /tmp/build.log; then
		return
	fi
	reason=$(sed -nE 's|^ERROR: failed to build:.*process "((/bin/)?sh -c )?(.*)" did not complete successfully: exit code: ([0-9]+).*|\\3 exited with code \\4|p' /tmp/build.log)
	echo "Failed: \${reason:-the image didn’t build}"
	exit 1
}
plan=()
secrets=()
public=()
env_file=$(mktemp)
for variable in $(compgen -e VARIABLE_ || true); do
	name=\${variable#VARIABLE_}
	for quote in "'" '"' '\`'; do
		[[ \${!variable} == *"$quote"* ]] || break
	done
	printf '%s=%s%s%s\\n' "$name" "$quote" "\${!variable}" "$quote" >>"$env_file"
	plan+=(--env "$name=\${!variable}")
	secrets+=(--secret "id=$name,env=$variable")
	case $name in
	NEXT_PUBLIC_* | NUXT_PUBLIC_* | PUBLIC_* | REACT_APP_* | VITE_*)
		public+=(--build-arg "$name=\${!variable}")
		;;
	esac
done
if [ -f Dockerfile ] && [ -z "$BUILD_COMMAND$START_COMMAND" ]; then
	build --secret "id=env,src=$env_file" "\${secrets[@]}" "\${public[@]}"
else
	add() {
		local given=VARIABLE_$1
		if [ -n "\${!given+set}" ]; then return; fi
		export "$1=$2"
		plan+=(--env "$1=$2")
		secrets+=(--secret "id=$1,env=$1")
	}
	if [ -n "$CUSTOM_START_COMMAND" ]; then
		START_COMMAND=$CUSTOM_START_COMMAND
		add RAILPACK_NO_SPA 1
	elif [ -n "$OUTPUT_DIRECTORY" ]; then
		add RAILPACK_SPA_OUTPUT_DIR "$OUTPUT_DIRECTORY"
	fi
	if [ -n "$BUILD_COMMAND" ]; then plan+=(--build-cmd "$BUILD_COMMAND"); fi
	if [ -n "$START_COMMAND" ]; then plan+=(--start-cmd "$START_COMMAND"); fi
	if [ -n "$BUILD_COMMAND" ] && [ -f package.json ] && [ ! -f railpack.json ]; then
		echo '{"provider":"node"}' >railpack.json
	fi
	prepare() {
		if ~/bin/railpack prepare . --error-missing-start --plan-out /tmp/plan.json --info-out /tmp/info.json "\${plan[@]}" >/tmp/plan.log 2>&1; then
			return
		fi
		cat /tmp/plan.log
		echo "Failed: $(sed -nE 's/^ *✖ *//p' /tmp/plan.log | head -1)"
		exit 1
	}
	prepare
	missing=$(jq -r --arg packages "$PACKAGES" '($packages | split(" ")) - (.resolvedPackages // {} | keys) | join(" ")' /tmp/info.json)
	if [ -n "$missing" ]; then
		add RAILPACK_PACKAGES "$missing"
		prepare
	fi
	sed -nE 's/^ *↳ *//p' /tmp/plan.log
	build --build-arg "BUILDKIT_SYNTAX=ghcr.io/railwayapp/railpack-frontend:$version" \\
		--file /tmp/plan.json "\${secrets[@]}"
fi

config=$(tar xOf ~/image/image.tar manifest.json | jq -r '.[0].Config')
tar xOf ~/image/image.tar "$config" | jq -r '.config.ExposedPorts // {} | keys[]' >~/image/ports
echo "Image ready, $(du -m ~/image/image.tar | cut -f1) MB"
nohup python3 -m http.server ${IMAGE_PORT} --bind 127.0.0.1 --directory ~/image >/dev/null 2>&1 &
`;

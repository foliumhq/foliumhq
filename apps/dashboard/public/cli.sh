#!/bin/sh
set -eu

fail() {
	echo "$1" >&2
	exit 1
}

main() {
	case "$(uname -s)" in
	Linux) os=linux ;;
	Darwin) os=darwin ;;
	*) fail "This only installs on Linux and macOS. Elsewhere, run: npm install -g @foliumhq/cli" ;;
	esac
	case "$(uname -m)" in
	x86_64 | amd64) cpu=x64 ;;
	arm64 | aarch64) cpu=arm64 ;;
	*) fail "There is no folium for $(uname -m) yet" ;;
	esac
	if ls /lib/ld-musl-* >/dev/null 2>&1; then
		fail "On Alpine, run: npm install -g @foliumhq/cli"
	fi
	file="folium-$os-$cpu"

	url="https://github.com/foliumhq/foliumhq/releases/latest/download"
	folder="$HOME/.local/bin"
	if [ "$(id -u)" -eq 0 ]; then folder=/usr/local/bin; fi
	mkdir -p "$folder"
	draft=$(mktemp -d "$folder/.folium-XXXXXX")
	trap 'rm -rf "$draft"' EXIT

	echo "Downloading folium"
	download "$url/$file.tar.gz" "$draft/$file.tar.gz"
	download "$url/checksums.txt" "$draft/checksums.txt"
	(cd "$draft" && grep " $file.tar.gz\$" checksums.txt | check) ||
		fail "The download is damaged. Try again"
	tar -xzf "$draft/$file.tar.gz" -C "$draft"
	version=$("$draft/folium" --version) || fail "folium doesn't run on this machine"
	mv -f "$draft/folium" "$folder/folium"
	echo "Installed $version in $folder"

	case ":$PATH:" in
	*":$folder:"*) echo "Start with: folium login" ;;
	*) add_to_path "$folder" ;;
	esac
}

download() {
	if command -v curl >/dev/null; then
		curl -fsSL --retry 3 "$1" -o "$2" || fail "Couldn't download $1"
	elif command -v wget >/dev/null; then
		wget -qO "$2" "$1" || fail "Couldn't download $1"
	else
		fail "Install curl or wget first"
	fi
}

check() {
	if command -v sha256sum >/dev/null; then
		sha256sum -c - >/dev/null
	else
		shasum -a 256 -c - >/dev/null
	fi
}

add_to_path() {
	line="export PATH=\"$1:\$PATH\""
	case "${SHELL:-}" in
	*/zsh) profile="${ZDOTDIR:-$HOME}/.zshrc" ;;
	*/bash)
		profile="$HOME/.bashrc"
		if [ "$(uname -s)" = Darwin ]; then profile="$HOME/.bash_profile"; fi
		;;
	*/fish)
		profile="$HOME/.config/fish/conf.d/folium.fish"
		line="fish_add_path \"$1\""
		mkdir -p "$HOME/.config/fish/conf.d"
		;;
	*) profile="$HOME/.profile" ;;
	esac
	if ! grep -qsF "$line" "$profile"; then
		printf '\n%s\n' "$line" >>"$profile"
		echo "Added $1 to your PATH in $profile"
	fi
	echo "Open a new terminal, then start with: folium login"
}

main

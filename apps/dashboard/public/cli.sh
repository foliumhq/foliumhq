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
	if [ -e /etc/alpine-release ]; then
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
	*":$folder:"*)
		found=$(command -v folium)
		if [ "$found" != "$folder/folium" ]; then
			echo "Your terminal runs another copy first, in $found. Remove that one"
		fi
		echo "Start with: folium login"
		;;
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

find_login_profile() {
	for name in .bash_profile .bash_login .profile; do
		if [ -e "$HOME/$name" ]; then
			echo "$HOME/$name"
			return
		fi
	done
	echo "$HOME/.bash_profile"
}

add_to_path() {
	line="export PATH=\"$1:\$PATH\""
	case "${SHELL:-}" in
	*/zsh) profile="${ZDOTDIR:-$HOME}/.zshrc" ;;
	*/bash)
		profile="$HOME/.bashrc"
		if [ "$(uname -s)" = Darwin ]; then profile=$(find_login_profile); fi
		;;
	*/fish)
		profile="${XDG_CONFIG_HOME:-$HOME/.config}/fish/conf.d/folium.fish"
		line="fish_add_path \"$1\""
		mkdir -p "$(dirname "$profile")"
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

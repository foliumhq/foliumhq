export const makeInstallScript = (
	url: string,
	discovery: ReadonlyArray<string>,
) => `#!/bin/sh
set -eu

token="\${1:?Copy the whole command from Folium, including the code at the end}"
if [ "$(id -u)" -ne 0 ]; then
	echo "Run this as root: put sudo before sh" >&2
	exit 1
fi
if [ "$(uname -m)" != "x86_64" ]; then
	echo "Folium only runs on x86_64 machines for now" >&2
	exit 1
fi

program=/usr/local/bin/foliumd.new
mkdir -p /usr/local/bin
curl -fsSL "${url}/install/foliumd" -o "$program"
chmod 755 "$program"
discovery="${discovery.join(" ")}"
if [ -n "$discovery" ] && ! FOLIUM_URL="${url}" FOLIUM_TOKEN="$token" "$program" check $discovery; then
	rm "$program"
	exit 1
fi

if ! command -v docker >/dev/null; then
	echo "Installing Docker"
	curl -fsSL https://get.docker.com | sh
fi
if ! command -v tc >/dev/null && command -v dnf >/dev/null; then
	echo "Installing tc, for the network between your servers"
	dnf install -y iproute-tc || true
fi
if ! command -v nft >/dev/null; then
	echo "Installing nftables, so apps on public ports see who's visiting"
	if command -v dnf >/dev/null; then
		dnf install -y nftables || true
	else
		apt-get update && apt-get install -y nftables || true
	fi
fi

echo "Installing Folium"
mv "$program" /usr/local/bin/foliumd

mkdir -p /etc/folium
umask 077
cat > /etc/folium/env <<EOF
FOLIUM_URL=${url}
FOLIUM_TOKEN=$token
EOF
cat > /etc/systemd/system/foliumd.service <<EOF
[Unit]
Description=Folium
After=network-online.target docker.service
Wants=network-online.target

[Service]
EnvironmentFile=/etc/folium/env
ExecStart=/usr/local/bin/foliumd
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable foliumd
systemctl restart foliumd
echo "Done. This server is connecting to Folium"
`;

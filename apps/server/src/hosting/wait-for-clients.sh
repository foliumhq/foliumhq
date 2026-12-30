set -eu -o pipefail
ask() { psql -X -qAt "postgresql://folium:$GATEWAY_PASSWORD@127.0.0.1:6432/pgbouncer?sslmode=disable" -c "$1" | awk -F'|' "$2"; }
quiet=0
before=
until [ "$quiet" -ge 15 ]; do
	clients=$(ask "show clients" '$3 == "postgres"')
	now=$(ask "show stats_totals" '$1 == "postgres"')
	if [ -z "$clients" ] && [ "$now" = "$before" ]; then quiet=$((quiet + 1)); else quiet=0; fi
	before=$now
	sleep 1
done

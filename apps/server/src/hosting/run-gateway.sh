set -eu
cd /shared
sql() { psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
database() { PGPASSWORD=$POSTGRES_PASSWORD PGOPTIONS="-c default_transaction_read_only=off" sql -h 127.0.0.1 -U postgres -c "$1"; }
admin() { sql "postgresql://folium:$GATEWAY_PASSWORD@127.0.0.1:6432/pgbouncer?sslmode=disable" -c "$1"; }

refuse_if_any() { [ "$(database "$1")" = 0 ] || { echo "$2" >&2; exit 1; }; }

if [ ! -f gateway.ini ]; then
	refuse_if_any "select count(*) from pg_database where not datistemplate and datname <> 'postgres'" "It holds more than one database"
	refuse_if_any "select count(*) from pg_roles where rolcanlogin and rolname <> 'postgres'" "It has users besides postgres, which can’t move yet"
	secret=$(database "select rolpassword from pg_authid where rolname = 'postgres'")
	printf '"postgres" "%s"\n"folium" "%s"\n' "$secret" "$GATEWAY_PASSWORD" >users.txt
	ignored=$(database "select string_agg(name, ', ') from pg_settings where context in ('user', 'superuser') and (
		category ~ '^(Query Tuning|Resource Usage|Reporting and Logging|Statistics|Connections and Authentication / TCP)'
		or name ~ '_timeout$' or name in ('extra_float_digits', 'synchronous_commit', 'client_min_messages'))")
	cat >settings.ini <<INI
listen_addr = *
listen_port = 6432
unix_socket_dir =
auth_type = scram-sha-256
auth_file = /shared/users.txt
admin_users = folium
pool_mode = session
server_fast_close = 1
server_login_retry = 1
server_lifetime = 0
server_idle_timeout = 60
query_wait_timeout = 60
dns_nxdomain_ttl = 1
max_client_conn = 2000
default_pool_size = 2000
track_extra_parameters = IntervalStyle, search_path
ignore_startup_parameters = $ignored
log_connections = 0
log_disconnections = 0
INI
	{ printf '[databases]\npostgres = host=127.0.0.1 port=5432 dbname=postgres user=postgres password=%s\n[pgbouncer]\nserver_tls_sslmode = disable\n' "$POSTGRES_PASSWORD"; cat settings.ini; } >gateway.ini
	chown postgres users.txt gateway.ini
	chmod 600 users.txt gateway.ini
fi

ulimit -n 65536
pgbouncer -u postgres /shared/gateway.ini &
gateway=$!
trap 'kill -TERM $gateway' TERM INT
while kill -0 "$gateway" 2>/dev/null; do
	paused_at=$(stat -c %Y paused 2>/dev/null || date +%s)
	if [ $(($(date +%s) - paused_at)) -gt 10 ] && rm paused; then
		until database "alter database postgres reset default_transaction_read_only" && admin "resume postgres"; do sleep 1; done
	fi
	if [ -f switched ]; then
		database "select count(pg_terminate_backend(pid)) from pg_stat_activity where client_addr <> '127.0.0.1'" >/dev/null 2>&1 || true
	fi
	sleep 2 &
	wait $! || true
done

set -euo pipefail
cd /shared
export PGAPPNAME=folium-move PGCONNECT_TIMEOUT=10
SOURCE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:5432/postgres?sslmode=disable&options=-c%20default_transaction_read_only%3Doff"
WORK=/tmp/move
SLOT=folium_move
TRY_AGAIN=75
copy=0

sql() { psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
source_sql() { sql "$SOURCE_URL" "$@"; }
gateway() { sql "postgresql://folium:$GATEWAY_PASSWORD@127.0.0.1:6432/pgbouncer?sslmode=disable" -c "$1"; }
stop_with() { echo "$1" >&2; exit 1; }
check_copy() { kill -0 "$copy" 2>/dev/null || stop_with "The copy stopped: $(grep -E 'ERROR|FATAL' copy.log | tail -1 | cut -c1-300)"; }
lag() {
	local replayed
	replayed=$(pgcopydb stream sentinel get --replay-lsn --dir "$WORK" --source "$SOURCE_URL" 2>/dev/null)
	source_sql -c "select pg_wal_lsn_diff(pg_current_wal_lsn(), '$replayed')::bigint"
}
read_shape() {
	source_sql -c "select md5(coalesce(string_agg(row::text, '' order by row::text), '')) from (
		select attrelid::regclass::text, attname, atttypid, attnotnull, atthasdef from pg_attribute join pg_class on pg_class.oid = attrelid
		where relnamespace not in ('pg_catalog'::regnamespace, 'information_schema'::regnamespace) and relkind in ('r', 'p', 'v', 'm', 'i', 'S') and relpersistence <> 't' and attnum > 0
			and relnamespace::regnamespace::text not like 'pg\_t%'
	) as row"
}
clean_source() {
	source_sql <<'SQL'
set client_min_messages = error;
drop event trigger if exists folium_move;
drop event trigger if exists folium_move_drops;
drop function if exists public.folium_move();
drop table if exists public.folium_move;
do $$
begin
	for attempt in 1..100 loop
		perform pg_terminate_backend(active_pid) from pg_replication_slots where slot_name = 'folium_move' and active;
		perform pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name = 'folium_move' and not active;
		exit when not exists (select from pg_replication_slots where slot_name = 'folium_move');
		perform pg_sleep(0.1);
	end loop;
end $$;
drop publication if exists folium_move;
SQL
	local kept=
	while read -r table; do
		source_sql -c "alter table if exists $table replica identity default" || kept+="$table"$'\n'
	done <keyless.txt
	printf '%s' "$kept" >keyless.txt
	[ -z "$kept" ]
}
stop_copy() {
	pkill -KILL pgcopydb || true
	wait "$copy" 2>/dev/null || true
}
clean_target() {
	sql "$TARGET_URL" >/dev/null 2>&1 -c "drop table if exists public.folium_move" -c "select pg_replication_origin_drop('folium_move') where pg_replication_origin_oid('folium_move') is not null" || true
}
finish() {
	trap '' TERM
	[ -f gateway.next ] && mv gateway.next gateway.ini
	gateway reload >/dev/null || exit "$TRY_AGAIN"
	gateway "resume postgres" >/dev/null 2>&1 || true
	trap - EXIT
	stop_copy
	clean_source >/dev/null 2>&1 || true
	clean_target
	exit 0
}
undo() {
	local status=$?
	trap - EXIT
	[ -f switched ] && exit "$TRY_AGAIN"
	stop_copy
	source_sql -c "select 1" >/dev/null 2>&1 || exit "$TRY_AGAIN"
	source_sql -c "alter database postgres reset default_transaction_read_only" >/dev/null 2>&1 || true
	rm -f paused
	gateway "resume postgres" >/dev/null 2>&1 || true
	clean_source >/dev/null 2>&1 || true
	clean_target
	exit "$status"
}

until gateway "show version" >/dev/null 2>&1; do sleep 0.2; done
[ -f switched ] && finish
touch keyless.txt
trap undo EXIT
trap '[ -f switched ] || exit 143' TERM
[ -z "${IS_CANCELLED:-}" ] || exit 143

[ "$(source_sql -c "select count(*) from pg_database where not datistemplate and datname <> 'postgres'")" = 0 ] || stop_with "It holds more than one database"
[ "$(source_sql -c "select count(*) from pg_roles where rolcanlogin and rolname <> 'postgres'")" = 0 ] || stop_with "It has users besides postgres, which can’t move yet"
[ "$(source_sql -c "select count(*) from pg_largeobject_metadata")" = 0 ] || stop_with "It stores large objects, which can’t move yet"
tries=0
until sql "$TARGET_URL" -c "select 1" >/dev/null; do
	tries=$((tries + 1))
	[ "$tries" -lt 6 ] || stop_with "This server couldn’t connect to PlanetScale"
	sleep 5
done
[ "$(sql "$TARGET_URL" -c "select has_function_privilege('pg_replication_origin_create(text)', 'execute') and has_parameter_privilege('session_replication_role', 'set')")" = t ] || stop_with "PlanetScale didn’t let Folium follow changes in this database"
[ "$(source_sql -c "select count(*) from pg_class where relpersistence = 'u' and relkind = 'r'")" = 0 ] || stop_with "It has unlogged tables, which can’t move yet"
unfollowed=$(source_sql -c "select string_agg(oid::regclass::text, ', ') from pg_class where relkind = 'r' and relreplident = 'n' and relnamespace not in ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)")
[ -z "$unfollowed" ] || stop_with "Changes to $unfollowed can’t be followed, because of its replica identity"
settings=$(source_sql -c "select string_agg(distinct split_part(setting, '=', 1), ', ') from pg_db_role_setting, unnest(setconfig) as setting where setting not like 'default\_transaction\_read\_only=%'")
[ -z "$settings" ] || stop_with "It has its own defaults for $settings, which can’t move yet"
available=$(sql "$TARGET_URL" -c "select name from pg_available_extensions")
for extension in $(source_sql -c "select extname from pg_extension"); do
	grep -qx "$extension" <<<"$available" || stop_with "PlanetScale doesn’t have the $extension extension"
done

source_sql -c "alter database postgres reset default_transaction_read_only"
clean_source >/dev/null
sql "$TARGET_URL" >/dev/null <<'SQL'
set client_min_messages = error;
select pg_replication_origin_drop('folium_move') where pg_replication_origin_oid('folium_move') is not null;
select format('drop %s if exists %s cascade', kind, name) from (
	select 1 as step, 'schema' as kind, quote_ident(nspname) as name, nspowner as owner, 'pg_namespace'::regclass as catalog, oid as id
	from pg_namespace where nspname !~ '^(pg|pscale)_' and nspname not in ('information_schema', 'public')
	union all
	select case relkind when 'S' then 3 else 2 end, case relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' when 'f' then 'foreign table' else 'table' end,
		oid::regclass::text, relowner, 'pg_class'::regclass, oid
	from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'S', 'f')
	union all
	select 4, 'routine', oid::regprocedure::text, proowner, 'pg_proc'::regclass, oid
	from pg_proc where pronamespace = 'public'::regnamespace
	union all
	select 5, 'type', oid::regtype::text, typowner, 'pg_type'::regclass, oid
	from pg_type t where typnamespace = 'public'::regnamespace and typtype in ('e', 'd', 'c', 'r') and (typrelid = 0 or exists (select from pg_class where oid = typrelid and relkind = 'c'))
) as leftover
where pg_has_role(owner, 'usage') and not exists (select from pg_depend where classid = catalog and objid = id and deptype = 'e')
order by step \gexec
SQL
source_sql -c "select oid::regclass from pg_class c where relkind = 'r' and relpersistence = 'p' and relreplident = 'd'
	and relnamespace not in ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
	and not exists (select from pg_index where indrelid = c.oid and indisprimary and indimmediate)" >keyless.txt
while read -r table; do source_sql -c "alter table $table replica identity full"; done <keyless.txt

source_sql -c "create table public.folium_move (id int primary key)" -c "create publication folium_move for all tables"
shape=$(read_shape)
rm -rf "$WORK"
pgcopydb clone --follow --plugin pgoutput --slot-name "$SLOT" --origin "$SLOT" --publication "$SLOT" \
	--dir "$WORK" --source "$SOURCE_URL" --target "$TARGET_URL" \
	--table-jobs 2 --index-jobs 2 --split-tables-larger-than 1GB \
	--no-owner --no-acl --no-comments --no-tablespaces --skip-ext-comments --skip-db-properties --skip-large-objects --skip-publications --restore-tolerance 0 --fail-fast >copy.log 2>&1 &
copy=$!
deadline=$((SECONDS + 600))
until [ -s "$WORK/schema/schema.dump" ] || [ -s "$WORK/schema/pre.dump" ]; do
	kill -0 "$copy" 2>/dev/null || stop_with "The copy didn’t start: $(grep -E 'ERROR|FATAL' copy.log | tail -1 | cut -c1-300)"
	[ "$SECONDS" -lt "$deadline" ] || stop_with "A transaction stayed open for 10 minutes, so the copy couldn’t start"
	sleep 0.2
done
source_sql <<'SQL'
create function public.folium_move() returns event_trigger language plpgsql as $$
declare is_kept boolean;
begin
	if tg_event = 'sql_drop' then
		select bool_and(is_temporary or object_type like '%pg_temp%') into is_kept from pg_event_trigger_dropped_objects();
	else
		select tg_tag = 'REFRESH MATERIALIZED VIEW' or bool_and(schema_name is not distinct from 'pg_temp') into is_kept from pg_event_trigger_ddl_commands();
	end if;
	if not is_kept then
		raise exception 'This database is moving to PlanetScale. Change its tables once it’s done';
	end if;
end $$;
create event trigger folium_move on ddl_command_end execute function public.folium_move();
create event trigger folium_move_drops on sql_drop execute function public.folium_move();
SQL
[ "$(read_shape)" = "$shape" ] || stop_with "Its tables changed while the copy started. Try again"
echo "Copying"

until [ "$(pgcopydb stream sentinel get --apply --dir "$WORK" --source "$SOURCE_URL" 2>/dev/null)" = enabled ] && [ "$(lag)" -lt 2000000 ]; do
	check_copy
	sleep 1
done
echo "Caught up"

apps="backend_type = 'client backend' and application_name !~ '^(folium|pgcopydb)' and pid <> pg_backend_pid()"
connections=$(source_sql -c "select count(*) from pg_stat_activity where $apps")
allowed=$(sql "$TARGET_URL" -c "select current_setting('max_connections')::int - current_setting('superuser_reserved_connections')::int - 5")
[ "$connections" -le "$allowed" ] || stop_with "Its apps hold $connections connections, and this PlanetScale size takes $allowed"

deadline=$((SECONDS + 600))
drained=no
until [ "$drained" = yes ]; do
	check_copy
	[ "$SECONDS" -lt "$deadline" ] || stop_with "A query kept running, so the switch never found a quiet moment"
	if [ "$(source_sql -c "select count(*) from pg_stat_activity where $apps and xact_start < now() - interval '1 second'")" != 0 ]; then
		sleep 1
		continue
	fi
	touch paused
	gateway "pause postgres" 2>/dev/null &
	pause=$!
	for _ in $(seq 50); do
		touch paused
		source_sql -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where $apps and state = 'idle'" >/dev/null
		if ! kill -0 "$pause" 2>/dev/null && [ "$(source_sql -c "select count(*) from pg_stat_activity where $apps")" = 0 ]; then drained=yes; break; fi
		sleep 0.05
	done
	[ "$drained" = yes ] && break
	kill "$pause" 2>/dev/null || true
	rm -f paused
	gateway "resume postgres"
	sleep 15
done
source_sql -c "alter database postgres set default_transaction_read_only = on" \
	-c "select count(pg_terminate_backend(pid)) from pg_stat_activity where $apps" >/dev/null
touch -c paused
deadline=$((SECONDS + 20))
marker=0
until [ "$(sql "$TARGET_URL" -c "select count(*) from public.folium_move where id = 1")" = 1 ]; do
	[ "$SECONDS" -lt "$deadline" ] && kill -0 "$copy" 2>/dev/null || stop_with "The last writes took too long to go over"
	marker=$((marker + 1))
	source_sql -c "insert into public.folium_move values ($marker)"
	touch -c paused
done
source_sql -c "select format('select setval(%L, %s, %L);', format('%I.%I', schemaname, sequencename), coalesce(last_value, start_value), last_value is not null) from pg_sequences" | sql "$TARGET_URL" >/dev/null

{ printf '[databases]\npostgres = %s\n[pgbouncer]\nserver_tls_sslmode = %s\n' "$GATEWAY_TARGET" require; cat settings.ini; } >gateway.next
chown --reference=gateway.ini gateway.next
chmod 600 gateway.next
mv paused switched || stop_with "The switch took too long"
finish

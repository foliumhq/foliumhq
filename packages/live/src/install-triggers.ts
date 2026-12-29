import type { PgClient } from "@effect/sql-pg";
import { Effect } from "effect";

export const installTriggers = Effect.fnUntraced(function* (
	sql: PgClient.PgClient,
) {
	yield* sql`select pg_advisory_xact_lock(hashtext('live'))`;
	yield* sql`create table if not exists live_actions (id text primary key)`;
	yield* sql`
		create or replace function live_changed() returns trigger language plpgsql as $$
		begin
			perform pg_notify('live', tg_table_name);
			return null;
		end $$`;
	yield* sql`
		do $$
		declare name text;
		begin
			for name in
				select tablename from pg_tables
				where schemaname = current_schema()
				and tablename !~ '^(cluster_|effect_queue|live_actions)'
				and not exists (
					select from pg_trigger
					where tgname = 'live_changed'
					and tgrelid = format('%I.%I', schemaname, tablename)::regclass
				)
			loop
				execute format(
					'create trigger live_changed after insert or update or delete or truncate on %I
					for each statement execute function live_changed()',
					name
				);
			end loop;
		end $$`;
});

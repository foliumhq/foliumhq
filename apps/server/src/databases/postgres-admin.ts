import type { NewUserAccess } from "@foliumhq/api/database";

const toIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;
const toLiteral = (text: string) => `'${text.replaceAll("'", "''")}'`;

const grantedRoles: Record<NewUserAccess, string> = {
	read: "pg_read_all_data",
	write: "pg_read_all_data, pg_write_all_data",
};

export const listTables = `
	select coalesce(json_agg(json_build_object(
		'name', case schemas.nspname
			when 'public' then tables.relname
			else schemas.nspname || '.' || tables.relname
		end,
		'reference', case schemas.nspname
			when 'public' then quote_ident(tables.relname)
			else format('%I.%I', schemas.nspname, tables.relname)
		end,
		'columns', array(
			select attname from pg_attribute
			where attrelid = tables.oid and attnum > 0 and not attisdropped
			order by attnum
		)
	) order by schemas.nspname <> 'public', schemas.nspname, tables.relname), '[]')
	from pg_class as tables
	join pg_namespace as schemas on schemas.oid = tables.relnamespace
	where tables.relkind in ('r', 'p', 'v', 'm', 'f')
	and not tables.relispartition
	and schemas.nspname <> 'information_schema'
	and schemas.nspname not like 'pg\\_%'`;

export const listUsers = `
	select json_agg(json_build_object('name', rolname, 'access', case
		when rolsuper then 'admin'
		when pg_has_role(oid, 'pg_write_all_data', 'member') then 'write'
		when pg_has_role(oid, 'pg_read_all_data', 'member') then 'read'
		else 'custom'
	end) order by not rolsuper, rolname)
	from pg_roles where rolcanlogin`;

export const listExtensions = `
	select json_agg(json_build_object(
		'name', name,
		'description', coalesce(comment, ''),
		'isInstalled', installed_version is not null
	) order by installed_version is null, name)
	from pg_available_extensions where name <> 'plpgsql'`;

export const addUser = (
	name: string,
	password: string,
	access: NewUserAccess,
) =>
	`create role ${toIdentifier(name)} login password ${toLiteral(password)} in role ${grantedRoles[access]}`;

export const removeUser = (name: string) => `
	select pg_terminate_backend(pid) from pg_stat_activity
	where usename = ${toLiteral(name)};
	drop role ${toIdentifier(name)}`;

const PUBLIC_LOGIN = "Folium public access";

export const removePublicLogins = `
	do $$ declare login text; begin
		for login in
			select rolname from pg_roles
			where shobj_description(oid, 'pg_authid') = ${toLiteral(PUBLIC_LOGIN)}
		loop
			execute format('alter role %I nologin password null', login);
			perform pg_terminate_backend(pid) from pg_stat_activity
			where usename = login;
			begin
				execute format('reassign owned by %I to postgres', login);
				execute format('drop owned by %I', login);
				execute format('drop role %I', login);
			exception when dependent_objects_still_exist then null;
			end;
		end loop;
	end $$`;

export const replacePublicLogin = (login: string, password: string) =>
	[
		removePublicLogins,
		addUser(login, password, "write"),
		`comment on role ${toIdentifier(login)} is ${toLiteral(PUBLIC_LOGIN)}`,
	].join(";");

export const setExtension = (name: string, isInstalled: boolean) =>
	isInstalled
		? `create extension if not exists ${toIdentifier(name)} cascade`
		: `drop extension if exists ${toIdentifier(name)}`;

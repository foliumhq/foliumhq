import {
	type DatabaseUser,
	QueryFailed,
	type QueryResult,
} from "@foliumhq/api/database";
import type { PublicAccess } from "@foliumhq/api/public-port";
import { Effect, SubscriptionRef } from "effect";
import { SecureRandom } from "effect/crypto";
import type { DemoState } from "./demo-handlers";

type DemoTable = {
	columns: ReadonlyArray<string>;
	rows: ReadonlyArray<ReadonlyArray<string | null>>;
};

const names = ["ana", "joe", "mia", "leo", "eva", "max", "zoe", "ian"];
const products = ["Canvas tote", "Enamel mug", "Notebook", "Wool socks"];

const demoTables: Record<string, DemoTable> = {
	customers: {
		columns: ["id", "email", "country"],
		rows: names.map((name, index) => [
			`${index + 1}`,
			`${name}@example.com`,
			index % 3 === 2 ? null : "BR",
		]),
	},
	orders: {
		columns: ["id", "email", "status", "total"],
		rows: Array.from({ length: 24 }, (_, index) => [
			`${4821 - index}`,
			`${names[index % names.length]}@example.com`,
			index % 5 === 3 ? "refunded" : "paid",
			`${((index * 37) % 290) + 12}.50`,
		]),
	},
	products: {
		columns: ["id", "name", "price"],
		rows: products.map((name, index) => [
			`${index + 1}`,
			name,
			`${index * 6 + 14}.00`,
		]),
	},
};

const demoExtensions = {
	pg_trgm: "text similarity measurement and index searching based on trigrams",
	btree_gin: "support for indexing common datatypes in GIN",
	citext: "data type for case-insensitive character strings",
	hstore: "data type for storing sets of (key, value) pairs",
	pg_stat_statements:
		"track planning and execution statistics of all SQL statements executed",
	pgcrypto: "cryptographic functions",
	unaccent: "text search dictionary that removes accents",
};

const admin: DatabaseUser = { name: "postgres", access: "admin" };

const queryTables = Effect.fnUntraced(function* (text: string) {
	const [, name] = /\bfrom\s+"?([\w.]+)"?/i.exec(text) ?? [];
	if (name === undefined) {
		return [{ _tag: "Text", text: "Done. No rows changed" }] as const;
	}
	const table = demoTables[name];
	if (table === undefined) {
		return yield* new QueryFailed({
			message: `relation "${name}" does not exist`,
		});
	}
	const [, picked = "*"] = /select\s+([\s\S]+?)\s+from/i.exec(text) ?? [];
	const wanted = picked.split(",").map((column) => column.trim());
	const columns = picked === "*" ? table.columns : wanted;
	const missing = columns.find((column) => !table.columns.includes(column));
	if (missing !== undefined) {
		return yield* new QueryFailed({
			message: `column "${missing}" does not exist`,
		});
	}
	const [, limit = "1000"] = /limit\s+(\d+)/i.exec(text) ?? [];
	const rows = table.rows
		.slice(0, Number(limit))
		.map((row) =>
			columns.map((column) => row[table.columns.indexOf(column)] ?? null),
		);
	const result: QueryResult = {
		_tag: "Table",
		columns,
		rows,
		rowCount: rows.length,
	};
	return [result];
});

export const makeDemoDatabases = (
	state: SubscriptionRef.SubscriptionRef<DemoState>,
) => {
	const setUsers = (
		serviceId: string,
		change: (users: ReadonlyArray<DatabaseUser>) => ReadonlyArray<DatabaseUser>,
	) =>
		SubscriptionRef.update(state, (current) => ({
			...current,
			databaseUsers: new Map(current.databaseUsers).set(
				serviceId,
				change(current.databaseUsers.get(serviceId) ?? []),
			),
		}));

	const setAccess = (
		serviceId: string,
		change: (access: PublicAccess | null) => PublicAccess | null,
	) =>
		SubscriptionRef.update(state, (current) => ({
			...current,
			projects: current.projects.map((project) => ({
				...project,
				services: project.services.map((service) =>
					service.id === serviceId
						? { ...service, publicAccess: change(service.publicAccess) }
						: service,
				),
			})),
		}));

	return {
		OpenDatabase: ({ serviceId }: { serviceId: string }) =>
			setAccess(serviceId, () => ({
				login: "folium_k3v9x2",
				address: "relay.folium.run:20417",
				allowedIps: [],
			})),
		CloseDatabase: ({ serviceId }: { serviceId: string }) =>
			setAccess(serviceId, () => null),
		RenewPublicLogin: ({ serviceId }: { serviceId: string }) =>
			setAccess(
				serviceId,
				(access) =>
					access && {
						...access,
						login: `folium_${SecureRandom.randomHexUnsafe(4)}`,
					},
			),
		PublicPassword: () => Effect.succeed("demo"),
		ChangeAllowedIps: ({
			serviceId,
			added,
			removed,
		}: {
			serviceId: string;
			added: ReadonlyArray<string>;
			removed: ReadonlyArray<string>;
		}) =>
			setAccess(
				serviceId,
				(access) =>
					access && {
						...access,
						allowedIps: [...new Set([...access.allowedIps, ...added])].filter(
							(ip) => !removed.includes(ip),
						),
					},
			),
		RunQuery: Effect.fnUntraced(function* ({
			serviceId,
			text,
		}: {
			serviceId: string;
			text: string;
		}) {
			yield* Effect.sleep("300 millis");
			const { projects } = yield* SubscriptionRef.get(state);
			const service = projects
				.flatMap(({ services }) => services)
				.find(({ id }) => id === serviceId);
			const isRedis =
				service?.source._tag === "Database" &&
				service.source.engine === "redis";
			if (!isRedis) return yield* queryTables(text);
			const answer = /^\s*keys\b/i.test(text)
				? '1) "cart:4821"\n2) "session:ana"'
				: "(nil)";
			return [{ _tag: "Text", text: answer }] as const;
		}),
		Tables: () =>
			Effect.succeed(
				Object.entries(demoTables).map(([name, { columns }]) => ({
					name,
					reference: name,
					columns,
				})),
			),
		DatabaseUsers: ({ serviceId }: { serviceId: string }) =>
			Effect.map(SubscriptionRef.get(state), ({ databaseUsers }) => [
				admin,
				...(databaseUsers.get(serviceId) ?? []),
			]),
		AddDatabaseUser: ({
			serviceId,
			name,
			access,
		}: {
			serviceId: string;
			name: string;
			access: "read" | "write";
		}) =>
			setUsers(serviceId, (users) => [...users, { name, access }]).pipe(
				Effect.as({
					url: `postgresql://${name}:demo@postgres:5432/postgres?sslmode=disable`,
				}),
			),
		RemoveDatabaseUser: ({
			serviceId,
			name,
		}: {
			serviceId: string;
			name: string;
		}) =>
			setUsers(serviceId, (users) =>
				users.filter((user) => user.name !== name),
			),
		Extensions: ({ serviceId }: { serviceId: string }) =>
			Effect.map(SubscriptionRef.get(state), ({ extensions }) =>
				Object.entries(demoExtensions).map(([name, description]) => ({
					name,
					description,
					isInstalled: extensions.get(serviceId)?.includes(name) ?? false,
				})),
			),
		SetExtension: ({
			serviceId,
			name,
			isInstalled,
		}: {
			serviceId: string;
			name: string;
			isInstalled: boolean;
		}) =>
			SubscriptionRef.update(state, (current) => {
				const others = (current.extensions.get(serviceId) ?? []).filter(
					(other) => other !== name,
				);
				return {
					...current,
					extensions: new Map(current.extensions).set(
						serviceId,
						isInstalled ? [...others, name] : others,
					),
				};
			}),
	};
};

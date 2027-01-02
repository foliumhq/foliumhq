import {
	DatabasesRpc,
	DatabaseTable,
	DatabaseUser,
	Extension,
} from "@foliumhq/api/database";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Live, Reader } from "@foliumhq/live/live";
import { and, desc, eq } from "drizzle-orm";
import { Effect, RcMap, Schema, Semaphore } from "effect";
import { SecureRandom } from "effect/crypto";
import { deployments } from "../db/deploy-tables";
import { getPostgresUrl } from "../projects/databases";
import { findService } from "../projects/find-owned";
import {
	addUser,
	listExtensions,
	listTables,
	listUsers,
	removePublicLogins,
	removeUser,
	replacePublicLogin,
	setExtension,
} from "./postgres-admin";
import {
	changeAccess,
	changeAllowedIps,
	checkRelay,
	findAccess,
	makeLogin,
	openAccess,
} from "./public-access";
import { Queries } from "./queries";

const findDatabase = Effect.fn("findDatabase")(function* (serviceId: string) {
	const db = yield* Reader;
	const { name, port, source } = yield* findService(serviceId);
	if (source._tag !== "Database") {
		return yield* new Unavailable({ message: `${name} isn’t a database` });
	}
	const [live] = yield* db
		.select({ id: deployments.id, serverId: deployments.serverId })
		.from(deployments)
		.where(
			and(eq(deployments.serviceId, serviceId), eq(deployments.status, "live")),
		)
		.orderBy(desc(deployments.createdAt))
		.limit(1);
	if (live === undefined || live.serverId === null) {
		return yield* new Unavailable({ message: `${name} isn’t running yet` });
	}
	const { engine } = source;
	const { id: deploymentId, serverId } = live;
	return { address: `${name}:${port}`, engine, deploymentId, serverId };
});

export const DatabasesLive = DatabasesRpc.toLayer(
	Effect.gen(function* () {
		const live = yield* Live;
		const queries = yield* Queries;
		const locks = yield* RcMap.make({
			lookup: (_serviceId: string) => Semaphore.make(1),
		});
		const oneAtATime =
			({ serviceId }: { readonly serviceId: string }) =>
			<A, E, R>(change: Effect.Effect<A, E, R>) =>
				RcMap.get(locks, serviceId).pipe(
					Effect.flatMap((lock) => lock.withPermit(change)),
					Effect.scoped,
				);

		const ask = (
			database: Effect.Success<ReturnType<typeof findDatabase>>,
			text: string,
		) => {
			const { engine, deploymentId, serverId } = database;
			const id = SecureRandom.randomHexUnsafe(16);
			return queries.ask(serverId, { id, deploymentId, engine, text });
		};

		const administer = Effect.fnUntraced(function* (
			serviceId: string,
			text: string,
		) {
			const database = yield* live.read(findDatabase(serviceId));
			if (database.engine !== "postgres") {
				return yield* new Unavailable({ message: "Only Postgres has this" });
			}
			return { database, results: yield* ask(database, text) };
		});

		const list = <A>(
			serviceId: string,
			text: string,
			row: Schema.Codec<A, unknown>,
		) =>
			administer(serviceId, text).pipe(
				Effect.flatMap(({ results: [result] }) =>
					Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(row)))(
						result?._tag === "Table" ? result.rows[0]?.[0] : undefined,
					),
				),
				Effect.catchTag("SchemaError", Effect.die),
			);

		return {
			RunQuery: Effect.fn("RunQuery")(function* ({ serviceId, text }) {
				const database = yield* live.read(findDatabase(serviceId));
				return yield* ask(database, text);
			}),
			Tables: ({ serviceId }) => list(serviceId, listTables, DatabaseTable),
			DatabaseUsers: ({ serviceId }) =>
				list(serviceId, listUsers, DatabaseUser),
			AddDatabaseUser: Effect.fn("AddDatabaseUser")(function* ({
				serviceId,
				name,
				access,
			}) {
				const password = SecureRandom.randomHexUnsafe(24);
				const { database } = yield* administer(
					serviceId,
					addUser(name, password, access),
				);
				return { url: getPostgresUrl(database.address, password, name) };
			}),
			RemoveDatabaseUser: Effect.fn("RemoveDatabaseUser")(function* ({
				serviceId,
				name,
			}) {
				if (name === "postgres") {
					return yield* new Unavailable({
						message: "Your apps and Folium connect as postgres, so it stays",
					});
				}
				const access = yield* live.read(findAccess(serviceId));
				if (access?.login === name) {
					return yield* new Unavailable({
						message: "Public access uses this login. Turn it off first",
					});
				}
				yield* administer(serviceId, removeUser(name));
			}),
			Extensions: ({ serviceId }) => list(serviceId, listExtensions, Extension),
			SetExtension: ({ serviceId, name, isInstalled }) =>
				Effect.asVoid(administer(serviceId, setExtension(name, isInstalled))),
			OpenDatabase: Effect.fn("OpenDatabase")(
				function* ({ serviceId }) {
					if ((yield* live.read(findAccess(serviceId))) !== undefined) return;
					yield* checkRelay;
					const added = makeLogin();
					const { login, password } = added;
					yield* administer(serviceId, replacePublicLogin(login, password));
					yield* live
						.mutation(openAccess(serviceId, added))
						.pipe(
							Effect.onError(() =>
								Effect.ignore(administer(serviceId, removePublicLogins)),
							),
						);
				},
				(change, payload) => oneAtATime(payload)(change),
			),
			CloseDatabase: Effect.fn("CloseDatabase")(
				function* ({ serviceId }) {
					yield* live.mutation(
						changeAccess(serviceId, {
							serviceId: null,
							login: null,
							password: null,
							allowedIps: [],
						}),
					);
					yield* Effect.ignore(administer(serviceId, removePublicLogins));
				},
				(change, payload) => oneAtATime(payload)(change),
			),
			RenewPublicLogin: Effect.fn("RenewPublicLogin")(
				function* ({ serviceId }) {
					if ((yield* live.read(findAccess(serviceId))) === undefined) {
						return yield* new Unavailable({ message: "Public access is off" });
					}
					const added = makeLogin();
					const { login, password } = added;
					yield* administer(serviceId, replacePublicLogin(login, password));
					yield* live.mutation(changeAccess(serviceId, added));
				},
				(change, payload) => oneAtATime(payload)(change),
			),
			PublicPassword: ({ serviceId }) =>
				live
					.read(findAccess(serviceId))
					.pipe(Effect.map((access) => access?.password ?? null)),
			ChangeAllowedIps: ({ serviceId, added, removed }) =>
				live.mutation(changeAllowedIps(serviceId, added, removed)),
		};
	}),
);

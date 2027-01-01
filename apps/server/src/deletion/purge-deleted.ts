import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { Effect } from "effect";
import { removeCache } from "../builds/remove-cache";
import { servers, volumeRemovals } from "../db/deploy-tables";
import { removedAddresses } from "../db/domain-tables";
import { services } from "../db/project-tables";
import { holdAddresses } from "../domains/hold-addresses";
import { repeatEvery } from "../repeat-every";

const findDue = Effect.fn("findDue")(function* () {
	const db = yield* Reader;
	const dueServices = yield* db
		.select({ id: services.id })
		.from(services)
		.where(lte(services.purgeAt, sql`now()`));
	const dueServers = yield* db
		.select({ id: servers.id })
		.from(servers)
		.where(lte(servers.purgeAt, sql`now()`));
	return { dueServices, dueServers };
});

const removeService = Effect.fn("removeService")(function* (id: string) {
	const db = yield* Writer;
	const isDue = and(eq(services.id, id), lte(services.purgeAt, sql`now()`));
	yield* holdAddresses(isDue);
	const removed = yield* db.delete(services).where(isDue).returning();
	for (const { id: serviceId, volumePath, serverIds } of removed) {
		yield* removeCache.schedule({ serviceId });
		if (volumePath === null) continue;
		const holders = yield* db
			.select({ serverId: servers.id })
			.from(servers)
			.where(inArray(servers.id, serverIds));
		for (const { serverId } of holders) {
			yield* db.insert(volumeRemovals).values({ serviceId, serverId });
		}
	}
});

const removeServer = Effect.fn("removeServer")(function* (id: string) {
	const db = yield* Writer;
	yield* db
		.delete(servers)
		.where(and(eq(servers.id, id), lte(servers.purgeAt, sql`now()`)));
});

const releaseAddresses = Effect.fn("releaseAddresses")(function* () {
	const db = yield* Writer;
	yield* db
		.delete(removedAddresses)
		.where(lte(removedAddresses.releaseAt, sql`now()`));
});

const attempt = <A, E, R>(name: string, purge: Effect.Effect<A, E, R>) =>
	purge.pipe(
		Effect.tapCause((cause) =>
			Effect.logWarning(`Couldn’t purge ${name}`, cause),
		),
		Effect.ignoreCause,
	);

export const purgeDeleted = Effect.fn("purgeDeleted")(function* () {
	const live = yield* Live;
	const { dueServices, dueServers } = yield* live.read(findDue());

	for (const { id } of dueServices) {
		yield* attempt(`service ${id}`, live.mutation(removeService(id)));
	}
	for (const { id } of dueServers) {
		yield* attempt(`server ${id}`, live.mutation(removeServer(id)));
	}
	yield* attempt("old addresses", live.mutation(releaseAddresses()));
});

export const PurgeDeleted = repeatEvery(
	"1 minute",
	"PurgeDeleted",
	purgeDeleted(),
);

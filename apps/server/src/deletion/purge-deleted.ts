import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { Effect } from "effect";
import { servers, volumeRemovals } from "../db/deploy-tables";
import { domains, tunnels } from "../db/domain-tables";
import { hostings } from "../db/hosting-tables";
import { services } from "../db/project-tables";
import { Cloudflare } from "../domains/cloudflare";
import { repeatEvery } from "../repeat-every";

const findDue = Effect.fn("findDue")(function* () {
	const db = yield* Reader;
	const dueServices = yield* db
		.select({ id: services.id })
		.from(services)
		.where(lte(services.purgeAt, sql`now()`));
	const addresses = yield* db
		.select({ serviceId: domains.serviceId, name: domains.name })
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.where(and(lte(services.purgeAt, sql`now()`), eq(domains.isFolium, true)));
	const dueServers = yield* db
		.select({ id: servers.id, tunnelId: tunnels.tunnelId })
		.from(servers)
		.leftJoin(tunnels, eq(tunnels.serverId, servers.id))
		.where(lte(servers.purgeAt, sql`now()`));
	const ownTunnels = yield* db.select({ id: tunnels.tunnelId }).from(tunnels);
	return {
		dueServices,
		addresses,
		dueServers,
		ownTunnelIds: ownTunnels.map(({ id }) => id),
	};
});

const removeOldCopies = Effect.fn("removeOldCopies")(function* () {
	const db = yield* Writer;
	const due = and(
		eq(hostings.status, "live"),
		lte(hostings.oldCopyUntil, sql`now()`),
	);
	const copies = yield* db.select().from(hostings).where(due);
	for (const { serviceId, oldServerId: serverId } of copies) {
		if (serverId === null) continue;
		yield* db.insert(volumeRemovals).values({ serviceId, serverId });
	}
	yield* db
		.update(hostings)
		.set({ oldServerId: null, oldCopyUntil: null })
		.where(due);
});

const removeService = Effect.fn("removeService")(function* (id: string) {
	const db = yield* Writer;
	const copies = yield* db
		.select()
		.from(hostings)
		.where(eq(hostings.serviceId, id));
	const removed = yield* db
		.delete(services)
		.where(and(eq(services.id, id), lte(services.purgeAt, sql`now()`)))
		.returning();
	for (const { id: serviceId, volumePath, serverIds } of removed) {
		for (const { oldServerId } of copies) {
			if (volumePath !== null || oldServerId === null) continue;
			yield* db
				.insert(volumeRemovals)
				.values({ serviceId, serverId: oldServerId });
		}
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

const attempt = <A, E, R>(name: string, purge: Effect.Effect<A, E, R>) =>
	purge.pipe(
		Effect.tapCause((cause) =>
			Effect.logWarning(`Couldn’t purge ${name}`, cause),
		),
		Effect.ignoreCause,
	);

export const purgeDeleted = Effect.fn("purgeDeleted")(function* () {
	const live = yield* Live;
	const cloudflare = yield* Cloudflare;
	const { dueServices, addresses, dueServers, ownTunnelIds } =
		yield* live.read(findDue());

	yield* attempt("old database copies", live.mutation(removeOldCopies()));
	for (const { id } of dueServices) {
		const purge = Effect.gen(function* () {
			yield* Effect.forEach(
				addresses.filter(({ serviceId }) => serviceId === id),
				({ name }) => cloudflare.removeAddress(name, ownTunnelIds),
				{ discard: true },
			);
			yield* live.mutation(removeService(id));
		});
		yield* attempt(`service ${id}`, purge);
	}
	for (const { id, tunnelId } of dueServers) {
		const purge = Effect.gen(function* () {
			if (tunnelId !== null) yield* cloudflare.closeTunnel(tunnelId);
			yield* live.mutation(removeServer(id));
		});
		yield* attempt(`server ${id}`, purge);
	}
});

export const PurgeDeleted = repeatEvery(
	"1 minute",
	"PurgeDeleted",
	purgeDeleted(),
);

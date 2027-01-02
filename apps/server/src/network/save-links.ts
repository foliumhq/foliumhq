import { Writer } from "@foliumhq/live/live";
import { and, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { Report } from "../daemon/protocol";
import { serverLinks, servers } from "../db/deploy-tables";
import { explainLink } from "./explain-link";

export const saveLinks = Effect.fn("saveLinks")(function* (
	serverId: string,
	{ connected, failed }: Extract<Report, { _tag: "Links" }>,
) {
	const db = yield* Writer;
	const [self] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.id, serverId));
	if (self === undefined) return;
	const peers = yield* db
		.select()
		.from(servers)
		.where(
			and(
				eq(servers.organizationId, self.organizationId),
				inArray(servers.meshKey, [...connected, ...failed]),
				ne(servers.id, serverId),
			),
		);
	yield* db.delete(serverLinks).where(
		and(
			eq(serverLinks.serverId, serverId),
			notInArray(
				serverLinks.peerId,
				peers.map(({ id }) => id),
			),
		),
	);
	for (const peer of peers) {
		const isConnected = connected.some((key) => key === peer.meshKey);
		const changed = yield* db
			.insert(serverLinks)
			.values({ serverId, peerId: peer.id, isConnected })
			.onConflictDoUpdate({
				target: [serverLinks.serverId, serverLinks.peerId],
				set: { isConnected, changedAt: sql`now()` },
				setWhere: ne(serverLinks.isConnected, isConnected),
			})
			.returning();
		if (changed.length === 0 || isConnected) continue;
		yield* Effect.logWarning(
			`${self.name} can’t connect to ${peer.name}: ${explainLink(self, peer).message}`,
		).pipe(
			Effect.annotateLogs({
				"link.clouds": `${self.vendor ?? "unknown"}, ${peer.vendor ?? "unknown"}`,
				"link.routers": `${self.router ?? "unknown"}, ${peer.router ?? "unknown"}`,
			}),
		);
	}
});

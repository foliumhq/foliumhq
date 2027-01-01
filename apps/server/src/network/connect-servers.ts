import { Live, Writer } from "@foliumhq/live/live";
import { lte, sql } from "drizzle-orm";
import { Effect } from "effect";
import { linkRequests } from "../db/deploy-tables";
import { repeatEvery } from "../repeat-every";

export const connectServers = Effect.fn("connectServers")(function* (
	serverId: string,
	peerId: string,
) {
	const db = yield* Writer;
	const expiresAt = sql`now() + interval '1 hour'`;
	yield* db
		.insert(linkRequests)
		.values([
			{ serverId, peerId, expiresAt },
			{ serverId: peerId, peerId: serverId, expiresAt },
		])
		.onConflictDoUpdate({
			target: [linkRequests.serverId, linkRequests.peerId],
			set: { expiresAt },
		});
});

const forgetExpired = Effect.fn("forgetExpired")(function* () {
	const db = yield* Writer;
	yield* db.delete(linkRequests).where(lte(linkRequests.expiresAt, sql`now()`));
});

export const ExpiredLinks = repeatEvery(
	"1 minute",
	"ExpiredLinks",
	Effect.flatMap(Live, (live) => live.mutation(forgetExpired())),
);

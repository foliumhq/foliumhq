import { Writer } from "@foliumhq/live/live";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { domains } from "../db/domain-tables";

export const failDomains = Effect.fn("failDomains")(function* (
	serverId: string,
) {
	const db = yield* Writer;
	const issuing = and(
		eq(domains.serverId, serverId),
		eq(domains.isFolium, false),
		eq(domains.isDirect, true),
		eq(domains.status, "issuing"),
	);
	const failed = yield* db.select().from(domains).where(issuing);
	if (failed.length === 0) return;
	yield* db
		.update(domains)
		.set({
			status: "failed",
			error:
				"Another program on the server uses port 80 or 443. Stop it, and this finishes by itself",
		})
		.where(issuing);
});

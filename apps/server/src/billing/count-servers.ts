import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";

export const countServers = Effect.fn("countServers")(function* (
	organizationId: string,
) {
	const db = yield* Reader;
	const connected = yield* db
		.select({ id: servers.id })
		.from(servers)
		.where(
			and(eq(servers.organizationId, organizationId), isNull(servers.purgeAt)),
		);
	return connected.length;
});

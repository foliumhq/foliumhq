import { pickFreeName } from "@foliumhq/api/pick-free-name";
import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";

export const getFreeServerName = Effect.fn("getFreeServerName")(function* (
	organizationId: string,
	name: string,
) {
	const db = yield* Reader;
	const existing = yield* db
		.select({ name: servers.name })
		.from(servers)
		.where(
			and(eq(servers.organizationId, organizationId), isNull(servers.purgeAt)),
		);
	return pickFreeName(
		name,
		existing.map((other) => other.name),
	);
});

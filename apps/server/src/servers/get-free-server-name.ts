import { Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { pickFreeName } from "../pick-free-name";

export const getFreeServerName = Effect.fn("getFreeServerName")(function* (
	organizationId: string,
	name: string,
) {
	const db = yield* Reader;
	const existing = yield* db
		.select({ name: servers.name })
		.from(servers)
		.where(eq(servers.organizationId, organizationId));
	return pickFreeName(
		name,
		existing.map((other) => other.name),
	);
});

import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { findPlan } from "./find-plan";

export const hasServerRoom = Effect.fn("hasServerRoom")(function* (
	organizationId: string,
) {
	const plan = yield* findPlan(organizationId);
	if (plan === null) return true;
	const db = yield* Reader;
	const connected = yield* db
		.select({ id: servers.id })
		.from(servers)
		.where(
			and(eq(servers.organizationId, organizationId), isNull(servers.purgeAt)),
		);
	return connected.length < plan.serverLimit;
});

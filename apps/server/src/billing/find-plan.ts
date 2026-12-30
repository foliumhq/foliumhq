import { plans } from "@foliumhq/api/plan";
import { Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { ServerConfig } from "../config";
import { organizationPlans } from "../db/plan-tables";

export const findPlan = Effect.fn("findPlan")(function* (
	organizationId: string,
) {
	const { autumn } = yield* Effect.orDie(ServerConfig);
	if (Option.isNone(autumn)) return null;
	const db = yield* Reader;
	const [saved] = yield* db
		.select()
		.from(organizationPlans)
		.where(eq(organizationPlans.organizationId, organizationId));
	if (saved === undefined) {
		const { serverLimit } = plans.free;
		return { id: "free" as const, serverLimit, next: null };
	}
	const { plan, serverLimit, nextPlan, nextPlanAt } = saved;
	return {
		id: plan,
		serverLimit,
		next:
			nextPlan === null || nextPlanAt === null
				? null
				: { id: nextPlan, startsAt: DateTime.fromDateUnsafe(nextPlanAt) },
	};
});

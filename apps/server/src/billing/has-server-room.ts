import { Effect } from "effect";
import { countServers } from "./count-servers";
import { findPlan } from "./find-plan";

export const hasServerRoom = Effect.fn("hasServerRoom")(function* (
	organizationId: string,
) {
	const plan = yield* findPlan(organizationId);
	if (plan === null) return true;
	return (yield* countServers(organizationId)) < plan.serverLimit;
});

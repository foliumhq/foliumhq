import { CurrentUser } from "@foliumhq/api/auth";
import { BillingRpc, PlansRpc } from "@foliumhq/api/plan";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Live, Reader } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { members, organizations, users } from "../db/auth-tables";
import { checkOwner } from "../organizations/check-owner";
import { checkMember } from "../projects/find-owned";
import { Autumn } from "./autumn";
import { countServers } from "./count-servers";
import { findPlan } from "./find-plan";

export const PlansLive = LiveHandlers.toLayer(PlansRpc)({
	Plan: Effect.fn("Plan")(function* ({ organizationId }) {
		const { role } = yield* checkMember(organizationId);
		const plan = yield* findPlan(organizationId);
		if (plan === null) return null;
		return {
			...plan,
			serverCount: yield* countServers(organizationId),
			canChange: role === "owner",
		};
	}),
});

const findPayer = Effect.fn("findPayer")(function* (organizationId: string) {
	const db = yield* Reader;
	const { id: userId } = yield* CurrentUser;
	yield* checkOwner(organizationId);
	const plan = yield* findPlan(organizationId);
	const [payer] = yield* db
		.select({
			organizationId: organizations.id,
			name: organizations.name,
			email: users.email,
		})
		.from(members)
		.innerJoin(organizations, eq(organizations.id, members.organizationId))
		.innerJoin(users, eq(users.id, members.userId))
		.where(
			and(
				eq(members.organizationId, organizationId),
				eq(members.userId, userId),
			),
		);
	if (plan === null || payer === undefined) {
		return yield* new Unavailable({ message: "This Folium has no plans" });
	}
	return { plan, payer };
});

const orUnavailable = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	effect.pipe(
		Effect.tapCause((cause) => Effect.logError("Autumn failed", cause)),
		Effect.mapError(
			() => new Unavailable({ message: "Billing didn’t answer. Try again" }),
		),
	);

export const BillingLive = BillingRpc.toLayer(
	Effect.gen(function* () {
		const live = yield* Live;
		const autumn = yield* Autumn;

		return {
			ChangePlan: Effect.fn("ChangePlan")(function* ({
				organizationId,
				plan: wanted,
			}) {
				const { plan, payer } = yield* live.read(findPayer(organizationId));
				if (plan.id !== wanted) {
					return yield* orUnavailable(autumn.changePlan(payer, wanted));
				}
				if (plan.next !== null) {
					const { isAgent } = yield* CurrentUser;
					if (isAgent) {
						return yield* new Unavailable({
							message:
								"Only a person can keep paying for a plan that ends, on the canvas",
						});
					}
					yield* orUnavailable(autumn.keepPlan(organizationId, wanted));
				}
				return { url: null };
			}),
			OpenBilling: Effect.fn("OpenBilling")(function* ({ organizationId }) {
				const { payer } = yield* live.read(findPayer(organizationId));
				return yield* orUnavailable(autumn.openPortal(payer));
			}),
		};
	}),
);

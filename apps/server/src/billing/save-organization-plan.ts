import { Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { organizations } from "../db/auth-tables";
import { organizationPlans } from "../db/plan-tables";

export const saveOrganizationPlan = Effect.fn("saveOrganizationPlan")(
	function* ({
		organizationId,
		...plan
	}: typeof organizationPlans.$inferInsert) {
		const db = yield* Writer;
		const [organization] = yield* db
			.select()
			.from(organizations)
			.where(eq(organizations.id, organizationId));
		if (organization === undefined) return;
		yield* db
			.insert(organizationPlans)
			.values({ organizationId, ...plan })
			.onConflictDoUpdate({
				target: organizationPlans.organizationId,
				set: plan,
			});
	},
);

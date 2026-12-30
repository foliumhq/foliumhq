import type { PlanId } from "@foliumhq/api/plan";
import { integer, snakeCase, text, timestamp } from "drizzle-orm/pg-core";
import { organizations } from "./auth-tables";

export const organizationPlans = snakeCase.table("organization_plans", {
	organizationId: text()
		.primaryKey()
		.references(() => organizations.id, { onDelete: "cascade" }),
	plan: text().$type<PlanId>().notNull(),
	serverLimit: integer().notNull(),
	nextPlan: text().$type<PlanId>(),
	nextPlanAt: timestamp({ withTimezone: true }),
});

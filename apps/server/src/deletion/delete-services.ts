import { Writer } from "@foliumhq/live/live";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { services } from "../db/project-tables";

export const inSevenDays = sql`now() + interval '7 days'`;

export const stopDeployments = Effect.fn("stopDeployments")(function* (
	condition: SQL,
) {
	const db = yield* Writer;
	yield* db
		.update(deployments)
		.set({ status: "cancelled" })
		.where(and(condition, eq(deployments.status, "running")));
	yield* db
		.update(deployments)
		.set({ status: "replaced" })
		.where(and(condition, eq(deployments.status, "live")));
});

export const deleteServices = Effect.fn("deleteServices")(function* (
	ids: Array<string>,
) {
	const db = yield* Writer;
	yield* stopDeployments(inArray(deployments.serviceId, ids));
	yield* db
		.update(hostings)
		.set({ status: "failed", error: null, gatewayDeploymentId: null })
		.where(
			and(
				inArray(hostings.serviceId, ids),
				inArray(hostings.status, ["creating", "copying", "cancelling"]),
			),
		);
	yield* db
		.update(services)
		.set({ purgeAt: inSevenDays })
		.where(inArray(services.id, ids));
});

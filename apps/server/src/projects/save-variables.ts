import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { startDeployment } from "../deployments/start-deployment";
import { findBadLine } from "./parse-variables";

export const saveVariables = Effect.fn("saveVariables")(function* (
	{ id: serviceId, variables: saved }: typeof services.$inferSelect,
	variables: string,
) {
	const db = yield* Writer;
	if (variables === saved) return { hasChanged: false };
	const badLine = findBadLine(variables);
	if (badLine !== undefined) {
		return yield* new Unavailable({
			message: `“${badLine}” has no value. Write it like NAME=value`,
		});
	}
	yield* db
		.update(services)
		.set({ variables })
		.where(eq(services.id, serviceId));
	const building = yield* db
		.select()
		.from(deployments)
		.where(
			and(
				eq(deployments.serviceId, serviceId),
				eq(deployments.status, "running"),
				isNull(deployments.image),
			),
		);
	if (building.length === 0) yield* startDeployment(serviceId);
	return { hasChanged: true };
});

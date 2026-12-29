import { Writer } from "@foliumhq/live/live";
import { aliasedTable, and, eq, gt, inArray, notExists } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { startDeployment } from "../deployments/start-deployment";

const newer = aliasedTable(deployments, "newer");

export const rebuildImage = Effect.fn("rebuildImage")(function* (
	deploymentId: string,
) {
	const db = yield* Writer;
	const replacements = db
		.select()
		.from(newer)
		.where(
			and(
				eq(newer.serviceId, deployments.serviceId),
				inArray(newer.status, ["running", "live"]),
				gt(newer.createdAt, deployments.createdAt),
			),
		);
	const lost = yield* db
		.select()
		.from(deployments)
		.where(
			and(
				eq(deployments.id, deploymentId),
				inArray(deployments.status, ["running", "live"]),
				notExists(replacements),
			),
		);
	for (const { serviceId, commit } of lost) {
		yield* startDeployment(serviceId, commit);
	}
});

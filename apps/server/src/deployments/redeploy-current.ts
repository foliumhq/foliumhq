import { Reader } from "@foliumhq/live/live";
import { desc, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { startDeployment } from "./start-deployment";

export const redeployCurrent = Effect.fn("redeployCurrent")(function* (
	serviceId: string,
) {
	const db = yield* Reader;
	const [current] = yield* db
		.select({ commit: deployments.commit })
		.from(deployments)
		.where(eq(deployments.serviceId, serviceId))
		.orderBy(
			sql`case ${deployments.status} when 'running' then 0 when 'live' then 1 else 2 end`,
			desc(deployments.createdAt),
		)
		.limit(1);
	yield* startDeployment(serviceId, current?.commit);
});

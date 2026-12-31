import { Reader } from "@foliumhq/live/live";
import { desc, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { startDeployment } from "./start-deployment";

export const redeployCurrent = Effect.fn("redeployCurrent")(function* (
	serviceId: string,
	keepsImage = false,
) {
	const db = yield* Reader;
	const [current] = yield* db
		.select()
		.from(deployments)
		.where(eq(deployments.serviceId, serviceId))
		.orderBy(
			sql`case ${deployments.status} when 'running' then 0 when 'live' then 1 else 2 end`,
			desc(deployments.createdAt),
		)
		.limit(1);
	const live = keepsImage && current?.status === "live" ? current : undefined;
	yield* startDeployment(serviceId, current?.commit, { live });
});

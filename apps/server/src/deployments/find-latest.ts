import { Reader } from "@foliumhq/live/live";
import { desc, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { toDeployment } from "./to-deployment";

export const findLatestDeployments = Effect.fn("findLatestDeployments")(
	function* (projectIds: ReadonlyArray<string>) {
		const db = yield* Reader;
		const rows = yield* db
			.selectDistinctOn([deployments.serviceId])
			.from(deployments)
			.innerJoin(services, eq(services.id, deployments.serviceId))
			.leftJoin(servers, eq(servers.id, deployments.serverId))
			.where(inArray(services.projectId, [...projectIds]))
			.orderBy(deployments.serviceId, desc(deployments.createdAt));
		return rows.map((row) => toDeployment(row.deployments, row.servers));
	},
);

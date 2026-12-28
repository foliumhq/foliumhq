import { Reader } from "@foliumhq/live/live";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import type { Workload } from "./protocol";

export const findWorkloads = Effect.fn("findWorkloads")(function* (
	serverId: string,
) {
	const db = yield* Reader;
	const rows = yield* db
		.select()
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.where(
			and(
				eq(deployments.serverId, serverId),
				inArray(deployments.status, ["running", "live"]),
			),
		)
		.orderBy(asc(deployments.createdAt));

	return rows.flatMap(({ deployments: { id, image }, services: service }) => {
		if (image === null) return [];
		const { name, projectId, port, environment, volumePath } = service;
		const workload: Workload = {
			deploymentId: id,
			serviceId: service.id,
			projectId,
			name,
			image,
			downloadPath:
				service.source._tag === "Repo" ? `/api/daemon/images/${id}` : null,
			port,
			environment,
			volumePath,
		};
		return [workload];
	});
});

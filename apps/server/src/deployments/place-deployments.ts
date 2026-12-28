import { Writer } from "@foliumhq/live/live";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { beginPhase } from "./phase";

export const placeDeployments = Effect.fn("placeDeployments")(function* (
	organizationId: string,
) {
	const db = yield* Writer;
	const online = yield* db
		.select()
		.from(servers)
		.where(
			and(
				eq(servers.organizationId, organizationId),
				eq(servers.status, "online"),
			),
		)
		.orderBy(desc(servers.freePercent));
	const unplaced = yield* db
		.select({
			id: deployments.id,
			image: deployments.image,
			isAutomatic: services.isPlacementAutomatic,
			serverIds: services.serverIds,
		})
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(
			and(
				eq(projects.organizationId, organizationId),
				eq(deployments.status, "running"),
				isNull(deployments.serverId),
			),
		);

	for (const { id, image, isAutomatic, serverIds } of unplaced) {
		const server = online.find(
			(candidate) => isAutomatic || serverIds.includes(candidate.id),
		);
		if (image === null || server === undefined) continue;
		yield* db
			.update(deployments)
			.set({ serverId: server.id, deploy: yield* beginPhase(server.name) })
			.where(eq(deployments.id, id));
	}
});

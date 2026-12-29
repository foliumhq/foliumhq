import { Writer } from "@foliumhq/live/live";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { assignPrivateAddresses } from "./assign-private-addresses";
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
				isNull(servers.purgeAt),
			),
		)
		.orderBy(desc(servers.freePercent));
	const unplaced = yield* db
		.select({
			id: deployments.id,
			image: deployments.image,
			serviceId: services.id,
			projectId: services.projectId,
			isAutomatic: services.isPlacementAutomatic,
			serverIds: services.serverIds,
			volumePath: services.volumePath,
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

	for (const { id, image, serviceId, projectId, ...placement } of unplaced) {
		const { isAutomatic, serverIds, volumePath } = placement;
		const current = online.find((server) => serverIds.includes(server.id));
		const hasDataElsewhere = volumePath !== null && serverIds.length > 0;
		const canMove = isAutomatic && !hasDataElsewhere;
		const server = current ?? (canMove ? online[0] : undefined);
		if (image === null || server === undefined) continue;

		yield* db
			.update(services)
			.set({ serverIds: [server.id] })
			.where(eq(services.id, serviceId));
		yield* db
			.update(deployments)
			.set({ serverId: server.id, deploy: yield* beginPhase(server.name) })
			.where(eq(deployments.id, id));
		yield* assignPrivateAddresses(projectId);
	}
});

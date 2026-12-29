import { Writer } from "@foliumhq/live/live";
import { and, arrayContains, asc, eq, inArray, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { placeDeployments } from "../deployments/place-deployments";
import { startDeployment } from "../deployments/start-deployment";
import {
	deleteServices,
	inSevenDays,
	stopDeployments,
} from "./delete-services";
import { isOnServer } from "./is-on-server";

export const deleteServer = Effect.fn("deleteServer")(function* ({
	id: serverId,
	organizationId,
}: typeof servers.$inferSelect) {
	const db = yield* Writer;
	const hosted = yield* db
		.select()
		.from(services)
		.where(and(yield* isOnServer(serverId), isNull(services.purgeAt)));
	const databases = hosted.filter(({ volumePath }) => volumePath !== null);
	const apps = hosted.filter(({ volumePath }) => volumePath === null);
	const active = yield* db
		.select()
		.from(deployments)
		.where(
			and(
				inArray(
					deployments.serviceId,
					apps.map(({ id }) => id),
				),
				inArray(deployments.status, ["running", "live"]),
			),
		)
		.orderBy(asc(deployments.createdAt));

	yield* stopDeployments(eq(deployments.serverId, serverId));
	yield* deleteServices(databases.map(({ id }) => id));
	yield* db
		.update(servers)
		.set({ purgeAt: inSevenDays, status: "offline" })
		.where(eq(servers.id, serverId));
	yield* db
		.update(services)
		.set({ serverIds: [], isPlacementAutomatic: true })
		.where(
			and(
				arrayContains(services.serverIds, [serverId]),
				isNull(services.volumePath),
			),
		);

	for (const { id } of apps) {
		const last = active.findLast(({ serviceId }) => serviceId === id);
		if (last?.serverId === serverId) yield* startDeployment(id, last.commit);
	}
	yield* placeDeployments(organizationId);
});

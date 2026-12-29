import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import {
	aliasedTable,
	and,
	desc,
	eq,
	inArray,
	isNotNull,
	isNull,
	ne,
} from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { services } from "../db/project-tables";
import { redeployAffected } from "../deployments/redeploy-affected";
import { startDeployment } from "../deployments/start-deployment";
import { getFreeName } from "../projects/get-free-name";
import { findProjectServices } from "../projects/prepare-service";

const other = aliasedTable(domains, "other");

const dropReusedDomains = Effect.fn("dropReusedDomains")(function* (
	serviceId: string,
) {
	const db = yield* Writer;
	const reused = yield* db
		.select({ id: domains.id })
		.from(domains)
		.innerJoin(
			other,
			and(eq(other.name, domains.name), ne(other.id, domains.id)),
		)
		.innerJoin(services, eq(services.id, other.serviceId))
		.where(
			and(
				eq(domains.serviceId, serviceId),
				eq(other.serverId, domains.serverId),
				isNull(services.purgeAt),
			),
		);
	yield* db.delete(domains).where(
		inArray(
			domains.id,
			reused.map(({ id }) => id),
		),
	);
});

export const restoreService = Effect.fn("restoreService")(function* ({
	id,
	projectId,
	name: oldName,
	serverIds,
	volumePath,
}: typeof services.$inferSelect) {
	const db = yield* Writer;
	const [deletedServer] = yield* db
		.select()
		.from(servers)
		.where(and(inArray(servers.id, serverIds), isNotNull(servers.purgeAt)));
	if (volumePath !== null && deletedServer !== undefined) {
		return yield* new Unavailable({
			message: `Its data is on ${deletedServer.name}. Restore that server first`,
		});
	}

	yield* dropReusedDomains(id);
	const before = yield* findProjectServices(projectId);
	const name = yield* getFreeName(projectId, oldName);
	yield* db
		.update(services)
		.set({ name, purgeAt: null })
		.where(eq(services.id, id));
	const [last] = yield* db
		.select()
		.from(deployments)
		.where(
			and(eq(deployments.serviceId, id), eq(deployments.status, "replaced")),
		)
		.orderBy(desc(deployments.createdAt))
		.limit(1);
	yield* startDeployment(id, last?.commit);
	yield* redeployAffected(before, yield* findProjectServices(projectId), id);
	return { name };
});

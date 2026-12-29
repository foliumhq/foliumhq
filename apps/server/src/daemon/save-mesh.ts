import { Writer } from "@foliumhq/live/live";
import { and, eq, inArray, ne } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { assignPrivateAddresses } from "../deployments/assign-private-addresses";

export const saveMesh = Effect.fn("saveMesh")(function* (
	serverId: string,
	mesh: { readonly meshKey: string; readonly localAddress: string },
) {
	const db = yield* Writer;
	const ownOrganization = db
		.select({ id: servers.organizationId })
		.from(servers)
		.where(eq(servers.id, serverId));
	const [owner] = yield* db
		.select({ id: servers.id })
		.from(servers)
		.where(
			and(
				inArray(servers.organizationId, ownOrganization),
				eq(servers.meshKey, mesh.meshKey),
				ne(servers.id, serverId),
			),
		);
	if (owner !== undefined) {
		yield* Effect.logWarning("A server sent another server’s key", serverId);
		return;
	}

	yield* db.update(servers).set(mesh).where(eq(servers.id, serverId));
	const active = yield* db
		.selectDistinct({ projectId: services.projectId })
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.where(
			and(
				eq(deployments.serverId, serverId),
				inArray(deployments.status, ["running", "live"]),
			),
		);
	for (const { projectId } of active) {
		yield* assignPrivateAddresses(projectId);
	}
});

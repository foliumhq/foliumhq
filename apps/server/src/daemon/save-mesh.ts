import { Writer } from "@foliumhq/live/live";
import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { assignPrivateAddresses } from "../deployments/assign-private-addresses";

export const saveMesh = Effect.fn("saveMesh")(function* (
	serverId: string,
	mesh: { readonly meshKey: string; readonly localAddress: string },
) {
	const db = yield* Writer;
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

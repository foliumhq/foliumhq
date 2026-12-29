import { Live, Writer } from "@foliumhq/live/live";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, serverHeartbeats, servers } from "../db/deploy-tables";
import { repeatEvery } from "../repeat-every";
import { pending, waiting } from "./phase";
import { placeDeployments } from "./place-deployments";

export const moveStranded = Effect.fn("moveStranded")(function* () {
	const db = yield* Writer;
	const stranded = yield* db
		.select({ id: deployments.id, organizationId: servers.organizationId })
		.from(deployments)
		.innerJoin(servers, eq(servers.id, deployments.serverId))
		.leftJoin(serverHeartbeats, eq(serverHeartbeats.serverId, servers.id))
		.where(
			and(
				eq(deployments.status, "running"),
				eq(servers.status, "offline"),
				lt(
					sql`coalesce(${serverHeartbeats.seenAt}, ${servers.createdAt})`,
					sql`now() - interval '5 minutes'`,
				),
			),
		);
	if (stranded.length === 0) return;
	yield* db
		.update(deployments)
		.set({ serverId: null, deploy: waiting, start: pending })
		.where(
			inArray(
				deployments.id,
				stranded.map(({ id }) => id),
			),
		);
	const organizationIds = stranded.map(({ organizationId }) => organizationId);
	for (const id of new Set(organizationIds)) yield* placeDeployments(id);
});

export const StrandedDeployments = repeatEvery(
	"1 minute",
	"StrandedDeployments",
	Effect.flatMap(Live, (live) => live.mutation(moveStranded())),
);

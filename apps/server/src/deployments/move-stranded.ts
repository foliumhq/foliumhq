import { Live, Writer } from "@foliumhq/live/live";
import {
	aliasedTable,
	and,
	eq,
	exists,
	gt,
	inArray,
	isNull,
	lt,
	ne,
	notExists,
	or,
	sql,
} from "drizzle-orm";
import { Effect } from "effect";
import { deployments, serverHeartbeats, servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { findProjectServices } from "../projects/prepare-service";
import { findReferenced } from "../projects/resolve-variables";
import { repeatEvery } from "../repeat-every";
import { pending, waiting } from "./phase";
import { placeDeployments } from "./place-deployments";
import { startDeployment } from "./start-deployment";

const lastSeen = sql`coalesce(${serverHeartbeats.seenAt}, ${servers.createdAt})`;
const isGone = and(
	eq(servers.status, "offline"),
	lt(lastSeen, sql`now() - interval '5 minutes'`),
);

const other = aliasedTable(deployments, "other");
const spare = aliasedTable(servers, "spare");

export const moveStranded = Effect.fn("moveStranded")(function* () {
	const db = yield* Writer;
	const stranded = yield* db
		.select({ id: deployments.id, organizationId: servers.organizationId })
		.from(deployments)
		.innerJoin(servers, eq(servers.id, deployments.serverId))
		.leftJoin(serverHeartbeats, eq(serverHeartbeats.serverId, servers.id))
		.where(and(eq(deployments.status, "running"), isGone));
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

export const moveLive = Effect.fn("moveLive")(function* () {
	const db = yield* Writer;
	const spares = db
		.select()
		.from(spare)
		.where(
			and(
				eq(spare.organizationId, servers.organizationId),
				eq(spare.status, "online"),
			),
		);
	const replacements = db
		.select()
		.from(other)
		.leftJoin(spare, eq(spare.id, other.serverId))
		.where(
			and(
				eq(other.serviceId, deployments.serviceId),
				ne(other.id, deployments.id),
				or(
					eq(other.status, "running"),
					and(eq(other.status, "live"), eq(spare.status, "online")),
					and(
						gt(other.createdAt, lastSeen),
						sql`${other.commit}->>'sha' is not distinct from ${deployments.commit}->>'sha'`,
					),
				),
			),
		);
	const lost = yield* db
		.select({ service: services, commit: deployments.commit })
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.innerJoin(servers, eq(servers.id, deployments.serverId))
		.leftJoin(serverHeartbeats, eq(serverHeartbeats.serverId, servers.id))
		.where(
			and(
				eq(deployments.status, "live"),
				eq(services.isPlacementAutomatic, true),
				isNull(services.volumePath),
				isGone,
				exists(spares),
				notExists(replacements),
			),
		);
	const found = new Map(lost.map((row) => [row.service.id, row]));
	for (const { service, commit } of found.values()) {
		const project = yield* findProjectServices(service.projectId);
		const others = project.filter(({ id }) => id !== service.id);
		const isTied =
			findReferenced(service, others).length > 0 ||
			others.some((other) =>
				findReferenced(other, project).some(({ id }) => id === service.id),
			);
		if (!isTied) yield* startDeployment(service.id, commit);
	}
});

export const StrandedDeployments = repeatEvery(
	"1 minute",
	"StrandedDeployments",
	Effect.flatMap(Live, (live) =>
		Effect.andThen(live.mutation(moveStranded()), live.mutation(moveLive())),
	),
);

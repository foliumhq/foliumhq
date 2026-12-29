import { Writer } from "@foliumhq/live/live";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { findCircle } from "../projects/find-circle";
import {
	canMove,
	findServerName,
	findProjectServices,
	prepareService,
} from "../projects/prepare-service";
import type { StoredService } from "../projects/resolve-variables";
import { assignPrivateAddresses } from "./assign-private-addresses";
import { beginPhase, endPhase, waiting } from "./phase";

const findDeploying = Effect.fn("findDeploying")(function* (
	used: ReadonlyArray<StoredService>,
) {
	const db = yield* Writer;
	const databaseIds = used
		.filter(({ kind }) => kind === "database")
		.map(({ id }) => id);
	const [deploying] = yield* db
		.select({ name: services.name })
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.where(
			and(
				inArray(deployments.serviceId, databaseIds),
				eq(deployments.status, "running"),
			),
		)
		.limit(1);
	return deploying;
});

const findNearby = Effect.fn("findNearby")(function* (
	{ id, kind }: StoredService,
	project: ReadonlyArray<StoredService>,
) {
	const others = project.filter((service) => service.id !== id);
	const users = yield* Effect.filter(others, (other) =>
		Effect.map(prepareService(other, project), ({ used }) =>
			used.some((service) => service.id === id),
		),
	);
	const databases = others.filter((other) => other.kind === "database");
	const nearby =
		kind === "database" ? [...users, ...databases, ...others] : users;
	return nearby.flatMap(({ serverIds }) => serverIds);
});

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
		.select()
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

	for (const { deployments: deployment, services: service } of unplaced) {
		if (deployment.image === null) continue;
		const update = (values: Partial<typeof deployments.$inferInsert>) =>
			db
				.update(deployments)
				.set(values)
				.where(eq(deployments.id, deployment.id));

		const project = yield* findProjectServices(service.projectId);
		const { used, homeId, error } = yield* prepareService(service, project);
		if (error !== null) {
			yield* update({
				status: "failed",
				error,
				deploy: yield* endPhase(deployment.deploy, "failed"),
			});
			continue;
		}
		const isHomeOnline = online.some(({ id }) => id === homeId);
		const { circle, isClosed } = yield* findCircle(service, project);
		const isFree =
			homeId === null || (!isHomeOnline && isClosed && circle.every(canMove));
		if (!isFree && !isHomeOnline) {
			const where = yield* findServerName(homeId);
			yield* update({ deploy: { ...waiting, where } });
			continue;
		}
		const deploying = yield* findDeploying(used);
		if (deploying !== undefined) {
			yield* update({ deploy: { ...waiting, where: deploying.name } });
			continue;
		}

		const isMovable = canMove(service);
		const nearby = isMovable ? yield* findNearby(service, project) : [];
		const wanted = isFree ? [...service.serverIds, ...nearby] : [homeId];
		const [preferred] = wanted.flatMap((id) =>
			online.filter((server) => server.id === id),
		);
		const emptiest = isMovable && isFree ? online[0] : undefined;
		const server = preferred ?? emptiest;
		if (server === undefined) {
			yield* update({ deploy: waiting });
			continue;
		}

		yield* db
			.update(services)
			.set({ serverIds: [server.id] })
			.where(eq(services.id, service.id));
		yield* update({
			serverId: server.id,
			deploy: yield* beginPhase(server.name),
		});
		yield* assignPrivateAddresses(service.projectId);
	}
});

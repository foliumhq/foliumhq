import { signPermission } from "@foliumhq/api/relay-permission";
import { Reader } from "@foliumhq/live/live";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { deployments, servers, volumeRemovals } from "../db/deploy-tables";
import { domains, tunnels } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { parseVariables } from "../projects/parse-variables";
import { findMesh, toPrivateAddress } from "./find-mesh";
import type { Workload } from "./protocol";
import { toInternalName } from "./to-internal-name";

const getCommand = ({ source, environment }: typeof services.$inferSelect) => {
	const { REDIS_PASSWORD: password } = environment;
	const isRedis = source._tag === "Database" && source.engine === "redis";
	return isRedis && password !== undefined
		? ["redis-server", "--requirepass", password]
		: undefined;
};

const getHealthCheck = (
	{ kind, healthPath, source }: typeof services.$inferSelect,
	addresses: ReadonlyArray<typeof domains.$inferSelect>,
) => {
	if (kind === "database") return undefined;
	const live = addresses.filter(({ status }) => status === "live");
	const address = live.find(({ isFolium }) => !isFolium) ?? live[0];
	return {
		path: healthPath ?? "/",
		host: address?.name ?? "localhost",
		mustSucceed: healthPath !== null,
		mustAnswer: healthPath !== null || source._tag === "Repo",
	};
};

export const findDesired = Effect.fn("findDesired")(function* (
	serverId: string,
) {
	const db = yield* Reader;
	const [server] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.id, serverId));
	if (server === undefined) return null;
	if (server.purgeAt !== null) {
		return {
			serverId,
			workloads: [],
			tunnelToken: null,
			mesh: yield* findMesh(serverId),
		};
	}

	const removals = yield* db
		.select()
		.from(volumeRemovals)
		.where(eq(volumeRemovals.serverId, serverId))
		.orderBy(asc(volumeRemovals.serviceId));
	const [tunnel] = yield* db
		.select()
		.from(tunnels)
		.where(eq(tunnels.serverId, serverId));
	const rows = yield* db
		.select()
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(
			and(
				eq(deployments.serverId, serverId),
				inArray(deployments.status, ["running", "live"]),
			),
		)
		.orderBy(asc(deployments.createdAt));

	const serviceIds = rows.map(({ services: { id } }) => id);
	const addresses = yield* db
		.select()
		.from(domains)
		.where(inArray(domains.serviceId, serviceIds))
		.orderBy(asc(domains.name));

	const workloads = rows.flatMap(
		({
			deployments: deployment,
			services: service,
			projects: { privateNetwork },
		}) => {
			const { id, image, status, privateHost, startCommand, variables } =
				deployment;
			if (image === null) return [];
			const { name, projectId, volumePath } = service;
			const port = deployment.port ?? service.port;
			const isBuilt = service.source._tag === "Repo" && port !== null;
			const environment = {
				...service.environment,
				...(variables ?? parseVariables(service.variables)),
				...(isBuilt && { PORT: `${port}` }),
			};
			const served = addresses.filter(
				(domain) =>
					status === "live" &&
					domain.serviceId === service.id &&
					(domain.status !== "waiting-dns" || domain.serverId !== serverId),
			);
			const workload: Workload = {
				deploymentId: id,
				serviceId: service.id,
				projectId,
				name,
				internalName: toInternalName(name),
				image,
				downloadPath:
					service.source._tag === "Repo" ? `/api/daemon/images/${id}` : null,
				port,
				isLive: status === "live",
				command: getCommand(service),
				startCommand: startCommand ?? undefined,
				healthCheck: getHealthCheck(
					service,
					addresses.filter(({ serviceId }) => serviceId === service.id),
				),
				environment,
				volumePath,
				tunnelDomains: served
					.filter(({ isFolium }) => isFolium)
					.map((domain) => domain.name),
				publicDomains: served
					.filter(({ isFolium }) => !isFolium)
					.map((domain) => domain.name),
				privateAddress:
					privateNetwork === null || privateHost === null
						? null
						: toPrivateAddress(privateNetwork, privateHost),
			};
			return [workload];
		},
	);
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	const ownDomains = addresses.filter(
		(domain) =>
			!domain.isFolium &&
			domain.serverId === serverId &&
			domain.status !== "waiting-dns" &&
			workloads.some(
				({ serviceId, isLive }) => isLive && serviceId === domain.serviceId,
			),
	);
	const relayed = yield* Effect.transposeOption(
		Option.map(relay, ({ address, secret }) =>
			Effect.forEach(ownDomains, ({ name }) =>
				signPermission(secret, { serverId, name }).pipe(
					Effect.map((permission) => ({ name, permission })),
				),
			).pipe(
				Effect.map((relayedDomains) => ({ address, domains: relayedDomains })),
			),
		),
	);
	const isLeavingPorts = addresses.some(
		({ isFolium, serverId: movedTo, publishedAt }) =>
			!isFolium && movedTo !== serverId && publishedAt === null,
	);
	return {
		serverId,
		workloads,
		opensPorts:
			Option.isNone(relay) ||
			isLeavingPorts ||
			ownDomains.some(({ isDirect }) => isDirect),
		relay: Option.getOrUndefined(relayed),
		tunnelToken: tunnel?.token ?? null,
		mesh: yield* findMesh(serverId),
		removedVolumes: removals.map(({ serviceId }) => serviceId),
	};
});

import { Reader } from "@foliumhq/live/live";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { deployments, servers, volumeRemovals } from "../db/deploy-tables";
import { domains, tunnels } from "../db/domain-tables";
import { hostings } from "../db/hosting-tables";
import { projects, services } from "../db/project-tables";
import { findMoveJobs } from "../hosting/find-move-jobs";
import { getGateway } from "../hosting/run-gateway";
import { databases } from "../projects/databases";
import { parseVariables } from "../projects/parse-variables";
import { findMesh, toPrivateAddress } from "./find-mesh";
import type { Workload } from "./protocol";
import { toInternalName } from "./to-internal-name";

const getCommand = ({ source, environment }: typeof services.$inferSelect) => {
	if (source._tag !== "Database") return undefined;
	if (source.engine === "postgres") {
		return [
			"postgres",
			"-c",
			"wal_level=logical",
			"-c",
			"max_slot_wal_keep_size=10GB",
		];
	}
	const { REDIS_PASSWORD: password } = environment;
	return password === undefined
		? undefined
		: ["redis-server", "--requirepass", password];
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
		.leftJoin(hostings, eq(hostings.gatewayDeploymentId, deployments.id))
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
			hostings: hosting,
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
				volumePath:
					hosting === null ? volumePath : databases.postgres.volumePath,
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
				gateway:
					hosting === null || hosting.gatewayPassword === null
						? undefined
						: getGateway(
								hosting.gatewayPassword,
								service.environment.POSTGRES_PASSWORD ?? "",
							),
			};
			return [workload];
		},
	);
	return {
		serverId,
		workloads,
		tunnelToken: tunnel?.token ?? null,
		mesh: yield* findMesh(serverId),
		jobs: yield* findMoveJobs(serverId),
		removedVolumes: removals.map(({ serviceId }) => serviceId),
	};
});

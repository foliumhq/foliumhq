import { Reader } from "@foliumhq/live/live";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { domains, tunnels } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { parseVariables } from "../projects/parse-variables";
import { findMesh, toPrivateAddress } from "./find-mesh";
import type { Workload } from "./protocol";

const getCommand = ({ source, environment }: typeof services.$inferSelect) => {
	const { REDIS_PASSWORD: password } = environment;
	const isRedis = source._tag === "Database" && source.engine === "redis";
	return isRedis && password !== undefined
		? ["redis-server", "--requirepass", password]
		: undefined;
};

export const findDesired = Effect.fn("findDesired")(function* (
	serverId: string,
) {
	const db = yield* Reader;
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
			deployments: { id, image, status, privateHost, ...built },
			services: service,
			projects: { privateNetwork },
		}) => {
			if (image === null) return [];
			const { name, projectId, volumePath } = service;
			const port = built.port ?? service.port;
			const isBuilt = service.source._tag === "Repo" && port !== null;
			const environment = {
				...service.environment,
				...parseVariables(service.variables),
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
				image,
				downloadPath:
					service.source._tag === "Repo" ? `/api/daemon/images/${id}` : null,
				port,
				isLive: status === "live",
				command: getCommand(service),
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
	return {
		serverId,
		workloads,
		tunnelToken: tunnel?.token ?? null,
		mesh: yield* findMesh(serverId),
	};
});

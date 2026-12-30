import type { Project } from "@foliumhq/api/project";
import { Reader } from "@foliumhq/live/live";
import {
	and,
	asc,
	eq,
	getTableColumns,
	inArray,
	isNotNull,
	isNull,
	sql,
} from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { toInternalName } from "../daemon/to-internal-name";
import { deployments, imports, servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { publicPorts } from "../db/port-tables";
import { previews } from "../db/preview-tables";
import { connections, type projects, services } from "../db/project-tables";
import { findLatestDeployments } from "../deployments/find-latest";
import { findClaims, isContested } from "../domains/find-claims";
import { getRecords } from "../domains/get-records";
import { getTarget } from "../domains/get-target";
import { findReferenced, type StoredService } from "./resolve-variables";

const findConnections = (
	project: ReadonlyArray<StoredService>,
	links: ReadonlyArray<typeof connections.$inferSelect>,
) =>
	project.flatMap((service) => {
		const linked = links
			.filter(({ from }) => from === service.id)
			.map(({ to }) => to);
		const used = findReferenced(service, project).map(({ id }) => id);
		return [...new Set([...linked, ...used])]
			.filter((to) => to !== service.id && project.some(({ id }) => id === to))
			.map((to) => ({ from: service.id, to }));
	});

export const readProjects = Effect.fn("readProjects")(function* (
	found: ReadonlyArray<typeof projects.$inferSelect>,
) {
	const db = yield* Reader;
	const projectIds = found.map(({ id }) => id);
	const isWanted = and(
		inArray(services.projectId, projectIds),
		isNull(services.purgeAt),
	);
	const rows = yield* db
		.select()
		.from(services)
		.where(isWanted)
		.orderBy(asc(services.createdAt));
	const links = yield* db
		.select(getTableColumns(connections))
		.from(connections)
		.innerJoin(services, eq(services.id, connections.from))
		.where(isWanted);
	const addresses = yield* db
		.select({ ...getTableColumns(domains), address: servers.address })
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.leftJoin(servers, eq(servers.id, domains.serverId))
		.where(isWanted)
		.orderBy(asc(domains.createdAt));
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	const claims = yield* findClaims(addresses.map(({ name }) => name));
	const ports = yield* db
		.select(getTableColumns(publicPorts))
		.from(publicPorts)
		.innerJoin(services, eq(services.id, publicPorts.serviceId))
		.where(isWanted)
		.orderBy(asc(publicPorts.createdAt));
	const pictures = yield* db
		.select({
			serviceId: previews.serviceId,
			url: sql<string>`'/api/previews/' || ${previews.serviceId} || '?v=' || ${previews.deploymentId}`,
		})
		.from(previews)
		.innerJoin(services, eq(services.id, previews.serviceId))
		.where(and(isWanted, isNotNull(previews.image)));
	const latest = yield* findLatestDeployments(projectIds);
	const serving = yield* db
		.select({
			serviceId: deployments.serviceId,
			server: servers.status,
			internalPort: deployments.internalPort,
		})
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.leftJoin(servers, eq(servers.id, deployments.serverId))
		.where(and(isWanted, eq(deployments.status, "live")));
	const reading = yield* db
		.select()
		.from(imports)
		.where(inArray(imports.projectId, projectIds))
		.orderBy(asc(imports.createdAt));

	return found.map((project): Project => ({
		...project,
		services: rows
			.filter(({ projectId }) => projectId === project.id)
			.map(
				({
					column,
					row,
					isPlacementAutomatic,
					serverIds,
					startCommand,
					healthPath,
					...service
				}) => {
					const copies = serving.filter(
						({ serviceId }) => serviceId === service.id,
					);
					const named = copies.find(
						({ internalPort }) => internalPort !== null,
					);
					return {
						...service,
						internalAddress:
							named === undefined
								? null
								: `${toInternalName(service.name)}:${named.internalPort}`,
						settings: { startCommand, healthPath },
						position: { column, row },
						placement: { isAutomatic: isPlacementAutomatic, serverIds },
						domains: addresses
							.filter(({ serviceId }) => serviceId === service.id)
							.map(({ address, ...domain }) => ({
								...domain,
								dnsHost: null,
								records: getRecords({
									...domain,
									target: getTarget({ ...domain, address, relay }),
									isContested:
										Option.isSome(relay) &&
										isContested(claims, domain.name, project.organizationId),
								}),
							})),
						publicPorts: Option.match(relay, {
							onNone: () => [],
							onSome: ({ host }) =>
								ports
									.filter(({ serviceId }) => serviceId === service.id)
									.map(({ publicPort, ...port }) => ({
										...port,
										address: `${host}:${publicPort}`,
									})),
						}),
						deployment:
							latest.find(({ serviceId }) => serviceId === service.id) ?? null,
						isServing: copies.length > 0,
						isServerOffline:
							copies.length > 0 &&
							copies.every(({ server }) => server === "offline"),
						previewUrl:
							pictures.find(({ serviceId }) => serviceId === service.id)?.url ??
							null,
					};
				},
			),
		connections: findConnections(
			rows.filter(({ projectId }) => projectId === project.id),
			links,
		),
		imports: reading.filter(({ projectId }) => projectId === project.id),
	}));
});

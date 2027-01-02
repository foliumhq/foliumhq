import { Reader } from "@foliumhq/live/live";
import {
	aliasedTable,
	and,
	asc,
	desc,
	eq,
	inArray,
	isNull,
	ne,
	notExists,
	or,
	sql,
} from "drizzle-orm";
import { Effect } from "effect";
import { deployments } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { publicPorts } from "../db/port-tables";
import { projects, services } from "../db/project-tables";

const otherDomains = aliasedTable(domains, "other_domains");
const otherServices = aliasedTable(services, "other_services");
const otherProjects = aliasedTable(projects, "other_projects");

export const findRoutedDomains = Effect.fn("findRoutedDomains")(function* (
	serverId?: string,
) {
	const db = yield* Reader;
	const contested = db
		.select({ id: otherDomains.id })
		.from(otherDomains)
		.innerJoin(otherServices, eq(otherServices.id, otherDomains.serviceId))
		.innerJoin(otherProjects, eq(otherProjects.id, otherServices.projectId))
		.where(
			and(
				eq(otherDomains.name, domains.name),
				eq(otherDomains.isFolium, false),
				ne(otherProjects.organizationId, projects.organizationId),
				isNull(otherServices.purgeAt),
			),
		);
	return yield* db
		.selectDistinct({
			name: domains.name,
			serverId: domains.serverId,
			verifiedAt: domains.verifiedAt,
		})
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.innerJoin(
			deployments,
			and(
				eq(deployments.serviceId, domains.serviceId),
				eq(deployments.serverId, domains.serverId),
				eq(deployments.status, "live"),
			),
		)
		.where(
			and(
				serverId === undefined ? undefined : eq(domains.serverId, serverId),
				ne(domains.status, "waiting-dns"),
				or(eq(domains.isDirect, false), notExists(contested)),
			),
		)
		.orderBy(sql`${domains.verifiedAt} nulls first`, asc(domains.name));
});

export const findRoutedPorts = Effect.fn("findRoutedPorts")(function* (
	serviceIds?: ReadonlyArray<string>,
) {
	const db = yield* Reader;
	return yield* db
		.selectDistinctOn([publicPorts.id], {
			protocol: publicPorts.protocol,
			port: publicPorts.port,
			publicPort: publicPorts.publicPort,
			login: publicPorts.login,
			allowedIps: publicPorts.allowedIps,
			deploymentId: deployments.id,
			serverId: deployments.serverId,
		})
		.from(publicPorts)
		.innerJoin(
			deployments,
			and(
				eq(deployments.serviceId, publicPorts.serviceId),
				eq(deployments.status, "live"),
			),
		)
		.where(
			serviceIds === undefined
				? undefined
				: inArray(publicPorts.serviceId, serviceIds),
		)
		.orderBy(asc(publicPorts.id), desc(deployments.createdAt));
});

export const findRoutes = Effect.fn("findRoutes")(function* () {
	const routes = new Map<string, string>();
	for (const { name, serverId } of yield* findRoutedDomains()) {
		if (serverId !== null) routes.set(name, serverId);
	}
	for (const port of yield* findRoutedPorts()) {
		const { protocol, publicPort, serverId, login, allowedIps } = port;
		if (serverId === null) continue;
		if (login === null) {
			routes.set(`${protocol}:${publicPort}`, serverId);
			continue;
		}
		routes.set(`postgres:${publicPort}`, serverId);
		if (allowedIps.length > 0) {
			routes.set(`allowed:${publicPort}`, allowedIps.join(" "));
		}
	}
	const sorted = [...routes].sort(([a], [b]) => (a < b ? -1 : 1));
	return Object.fromEntries(sorted);
});

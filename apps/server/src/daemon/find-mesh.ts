import { Reader } from "@foliumhq/live/live";
import {
	and,
	asc,
	eq,
	getTableColumns,
	gt,
	inArray,
	isNull,
	sql,
} from "drizzle-orm";
import { Effect } from "effect";
import { DiscoveryConfig } from "../config";
import { deployments, linkRequests, servers } from "../db/deploy-tables";
import { domains, privateProxies } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { toInternalName } from "./to-internal-name";

const HOSTS_PER_NETWORK = 4_096;
const MESH_PORT = 51_840;
const FIRST_PRIVATE_ADDRESS = 192 * 65_536;

const toAddress = (number: number) =>
	`10.${[65_536, 256, 1].map((unit) => Math.floor(number / unit) % 256).join(".")}`;

export const toPrivateAddress = (network: number, host: number) =>
	toAddress(FIRST_PRIVATE_ADDRESS + network * HOSTS_PER_NETWORK + host);

type Server = typeof servers.$inferSelect;

const getPublicAddress = ({ meshEndpoint, address }: Server) =>
	meshEndpoint?.split(":")[0] ?? address;

const toPeer = (
	self: Server | undefined,
	server: Server & { readonly meshKey: string },
) => {
	const { meshKey, meshNumber, address, localAddress, meshEndpoint } = server;
	const isBehindSameRouter =
		self !== undefined && getPublicAddress(self) === getPublicAddress(server);
	const publicAddress = getPublicAddress(server);
	const open = publicAddress === null ? null : `${publicAddress}:${MESH_PORT}`;
	const local = localAddress === null ? null : `${localAddress}:${MESH_PORT}`;
	const endpoints = [isBehindSameRouter ? local : null, meshEndpoint, open];
	return {
		publicKey: meshKey,
		address: toAddress(meshNumber),
		endpoint: isBehindSameRouter ? localAddress : address,
		endpoints: [...new Set(endpoints.filter((endpoint) => endpoint !== null))],
	};
};

export const findMesh = Effect.fn("findMesh")(function* (serverId: string) {
	const db = yield* Reader;
	const [self] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.id, serverId));
	const ownProjectIds = db
		.select({ id: services.projectId })
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.where(
			and(
				eq(deployments.serverId, serverId),
				inArray(deployments.status, ["running", "live"]),
			),
		);
	const rows = yield* db
		.select({
			name: services.name,
			projectId: projects.id,
			network: projects.privateNetwork,
			status: deployments.status,
			host: deployments.privateHost,
			server: servers,
		})
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.innerJoin(servers, eq(servers.id, deployments.serverId))
		.where(
			and(
				inArray(projects.id, ownProjectIds),
				inArray(deployments.status, ["running", "live"]),
			),
		)
		.orderBy(asc(deployments.createdAt));

	const directDomains = yield* db
		.select({
			name: domains.name,
			serverId: domains.serverId,
			projectId: services.projectId,
			proxyHost: privateProxies.host,
		})
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.leftJoin(
			privateProxies,
			and(
				eq(privateProxies.projectId, services.projectId),
				eq(privateProxies.serverId, domains.serverId),
			),
		)
		.where(
			and(
				inArray(services.projectId, ownProjectIds),
				isNull(services.purgeAt),
				eq(domains.isFolium, false),
				eq(domains.status, "live"),
				eq(domains.pointsHere, true),
			),
		)
		.orderBy(asc(domains.name));

	const remote = rows.flatMap(({ network, host, server, ...row }) => {
		const { meshKey } = server;
		const isReachable = network !== null && host !== null && meshKey !== null;
		if (!isReachable || server.id === serverId) return [];
		return [{ ...row, network, host, server: { ...server, meshKey } }];
	});
	const localNames = rows
		.filter(({ server, status }) => server.id === serverId && status === "live")
		.map(({ projectId, name }) => `${projectId}/${name}`);

	const requested = yield* db
		.select(getTableColumns(servers))
		.from(linkRequests)
		.innerJoin(servers, eq(servers.id, linkRequests.peerId))
		.where(
			and(
				eq(linkRequests.serverId, serverId),
				gt(linkRequests.expiresAt, sql`now()`),
				isNull(servers.purgeAt),
			),
		)
		.orderBy(asc(servers.createdAt));
	const peers = new Map(
		[...remote.map(({ server }) => server), ...requested].flatMap((server) => {
			const { id, meshKey } = server;
			return meshKey === null
				? []
				: [[id, toPeer(self, { ...server, meshKey })]];
		}),
	);
	const networks = new Map(
		remote.map(({ projectId, network }) => {
			const others = remote.filter((other) => other.projectId === projectId);
			const addresses = others.map(({ server }) =>
				toAddress(server.meshNumber),
			);
			const hosts = others.filter(
				({ name, status }) =>
					status === "live" && !localNames.includes(`${projectId}/${name}`),
			);
			const served = directDomains.find(
				(domain) =>
					domain.projectId === projectId && domain.serverId === serverId,
			);
			const proxyHost = served?.proxyHost ?? null;
			return [
				projectId,
				{
					projectId,
					number: network,
					subnet: `${toPrivateAddress(network, 0)}/20`,
					peers: [...new Set(addresses)],
					hosts: Object.fromEntries(
						hosts.flatMap(({ name, host }) =>
							[name, toInternalName(name)].map((known) => [
								known,
								toPrivateAddress(network, host),
							]),
						),
					),
					proxyAddress:
						proxyHost === null
							? undefined
							: toPrivateAddress(network, proxyHost),
				},
			];
		}),
	);
	const privateDomains = directDomains.flatMap(
		({ name, projectId, serverId: ownerId, proxyHost }) => {
			const owner = remote.find(
				(other) => other.projectId === projectId && other.server.id === ownerId,
			);
			const proxyAddress =
				owner === undefined || proxyHost === null
					? undefined
					: toPrivateAddress(owner.network, proxyHost);
			const isReachable = ownerId === serverId || proxyAddress !== undefined;
			return isReachable ? [{ projectId, name, proxyAddress }] : [];
		},
	);
	return {
		address: toAddress(self?.meshNumber ?? 0),
		discovery: yield* DiscoveryConfig.pipe(Effect.orDie),
		peers: [...peers.values()],
		networks: [...networks.values()],
		domains: privateDomains,
	};
});

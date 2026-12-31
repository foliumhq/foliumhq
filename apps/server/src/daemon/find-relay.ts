import { getPortName, signPermission } from "@foliumhq/api/relay-permission";
import { Reader } from "@foliumhq/live/live";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { deployments } from "../db/deploy-tables";
import { publicPorts } from "../db/port-tables";

const findPorts = Effect.fn("findPorts")(function* (
	serverId: string,
	serviceIds: ReadonlyArray<string>,
) {
	const db = yield* Reader;
	const ports = yield* db
		.selectDistinctOn([publicPorts.id], {
			protocol: publicPorts.protocol,
			port: publicPorts.port,
			publicPort: publicPorts.publicPort,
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
		.where(inArray(publicPorts.serviceId, serviceIds))
		.orderBy(asc(publicPorts.id), desc(deployments.createdAt));
	return ports.filter((port) => port.serverId === serverId);
});

export const findRelay = Effect.fn("findRelay")(function* ({
	serverId,
	serviceIds,
	domains,
}: {
	readonly serverId: string;
	readonly serviceIds: ReadonlyArray<string>;
	readonly domains: ReadonlyArray<string>;
}) {
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	if (Option.isNone(relay)) return undefined;
	const { relays, secret } = relay.value;
	const addresses = relays.map(({ address }) => address);
	const [address] = addresses;
	if (address === undefined) return undefined;
	const ports = yield* findPorts(serverId, serviceIds);
	return {
		address,
		addresses,
		domains: yield* Effect.forEach(domains, (name) =>
			signPermission(secret, { serverId, name }).pipe(
				Effect.map((permission) => ({ name, permission })),
			),
		),
		ports: yield* Effect.forEach(
			ports,
			({ protocol, port, publicPort, deploymentId }) =>
				signPermission(secret, {
					serverId,
					name: getPortName(protocol, publicPort),
				}).pipe(
					Effect.map((permission) => ({
						protocol,
						port,
						publicPort,
						deploymentId,
						permission,
					})),
				),
		),
	};
});

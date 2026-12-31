import {
	getPortName,
	getRelayKey,
	signClaims,
} from "@foliumhq/api/relay-claims";
import { Reader } from "@foliumhq/live/live";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { deployments } from "../db/deploy-tables";
import type { domains } from "../db/domain-tables";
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
			openedAt: publicPorts.createdAt,
			deployedAt: deployments.createdAt,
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

const getTime = (date: Date | null) => date?.getTime() ?? 0;

export const findRelay = Effect.fn("findRelay")(function* ({
	serverId,
	serviceIds,
	domains: relayed,
}: {
	readonly serverId: string;
	readonly serviceIds: ReadonlyArray<string>;
	readonly domains: ReadonlyArray<typeof domains.$inferSelect>;
}) {
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	if (Option.isNone(relay)) return undefined;
	const { relays, secret } = relay.value;
	const addresses = relays.map(({ address }) => address);
	const ports = yield* findPorts(serverId, serviceIds);
	const names = [
		...relayed.map(({ name, verifiedAt }) => ({
			name,
			since: getTime(verifiedAt),
		})),
		...ports.map(({ protocol, publicPort, openedAt, deployedAt }) => ({
			name: getPortName(protocol, publicPort),
			since: Math.max(getTime(openedAt), getTime(deployedAt)),
		})),
	];
	return {
		addresses,
		publicKey: yield* getRelayKey(secret),
		claims: yield* signClaims(secret, { serverId, names }),
		domains: relayed.map(({ name }) => name),
		ports: ports.map(({ protocol, port, publicPort, deploymentId }) => ({
			protocol,
			port,
			publicPort,
			deploymentId,
		})),
	};
});

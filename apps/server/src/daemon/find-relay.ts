import { getRelayKey, signText } from "@foliumhq/api/relay-keys";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { findRoutedDomains, findRoutedPorts } from "../domains/find-routes";

export const findRelay = Effect.fn("findRelay")(function* (
	serverId: string,
	serviceIds: ReadonlyArray<string>,
) {
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	if (Option.isNone(relay)) return undefined;
	const { relays, secret } = relay.value;
	const domains = yield* findRoutedDomains(serverId);
	const routed = yield* findRoutedPorts(serviceIds);
	const ports = routed.filter((port) => port.serverId === serverId);
	const hasDatabase = ports.some(({ login }) => login !== null);
	const signature = yield* signText(secret, `server ${serverId}`);
	return {
		addresses: relays.map(({ address }) => address),
		publicKey: yield* getRelayKey(secret),
		token: `${signature}.${serverId}`,
		domains: [
			...domains.map(({ name }) => name),
			...(hasDatabase ? relays.map(({ host }) => host) : []),
		],
		ports: ports.map(({ protocol, port, publicPort, deploymentId }) => ({
			protocol,
			port,
			publicPort,
			deploymentId,
		})),
	};
});

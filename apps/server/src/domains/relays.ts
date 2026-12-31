import { and, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Config } from "effect";
import { Option } from "effect";
import type { RelayConfig } from "../config";
import { servers } from "../db/deploy-tables";

type Relay = Config.Success<typeof RelayConfig>;

const others = alias(servers, "others");
const isOutdated = and(
	eq(others.organizationId, servers.organizationId),
	isNull(others.purgeAt),
	isNull(others.closestRelay),
);

export const suggestedRelay = sql<string | null>`case
	when exists (select from ${servers} ${others} where ${isOutdated}) then null
	else ${servers.closestRelay}
end`;

export const findRelayFor = (relay: Relay, suggestedRelay: string | null) =>
	Option.flatMapNullishOr(
		relay,
		({ relays }) =>
			relays.find(({ address }) => address === suggestedRelay) ?? relays[0],
	);

export const getTarget = ({
	isDirect,
	address,
	suggestedRelay,
	relay,
}: {
	readonly isDirect: boolean;
	readonly address: string | null;
	readonly suggestedRelay: string | null;
	readonly relay: Relay;
}) => {
	const target = findRelayFor(relay, suggestedRelay);
	return isDirect || Option.isNone(target) ? address : target.value.address;
};

export const getAccepted = ({
	isDirect,
	address,
	closestRelay,
	relay,
}: {
	readonly isDirect: boolean;
	readonly address: string | null;
	readonly closestRelay: string | null;
	readonly relay: Relay;
}) => {
	if (isDirect || Option.isNone(relay)) return [address];
	const addresses = relay.value.relays.map(({ address }) => address);
	return closestRelay === null ? addresses.slice(0, 1) : addresses;
};

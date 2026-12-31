import type { Config } from "effect";
import { Option } from "effect";
import type { RelayConfig } from "../config";

export const findClosestRelay = (
	relay: Config.Success<typeof RelayConfig>,
	closestRelay: string | null,
) =>
	Option.flatMapNullishOr(
		relay,
		({ relays }) =>
			relays.find(({ address }) => address === closestRelay) ?? relays[0],
	);

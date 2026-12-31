import type { Config } from "effect";
import { Option } from "effect";
import type { RelayConfig } from "../config";
import { findClosestRelay } from "./find-closest-relay";

export const getTargets = ({
	isDirect,
	address,
	closestRelay,
	relay,
}: {
	readonly isDirect: boolean;
	readonly address: string | null;
	readonly closestRelay: string | null;
	readonly relay: Config.Success<typeof RelayConfig>;
}) => {
	if (isDirect || Option.isNone(relay)) {
		return { target: address, accepted: address === null ? [] : [address] };
	}
	const closest = findClosestRelay(relay, closestRelay);
	return {
		target: Option.isSome(closest) ? closest.value.address : null,
		accepted: relay.value.relays.map(({ address }) => address),
	};
};

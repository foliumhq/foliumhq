import { Option } from "effect";

export const getTarget = ({
	isDirect,
	address,
	relay,
}: {
	readonly isDirect: boolean;
	readonly address: string | null;
	readonly relay: Option.Option<{ readonly address: string }>;
}) => (isDirect || Option.isNone(relay) ? address : relay.value.address);

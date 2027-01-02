import type { Service } from "@foliumhq/api/project";
import type { Html } from "effect/ui/html";
import { CopyLine } from "./copy-line";

export type ConnectProps = { service: Service };

export function Connect<M>(
	h: Html.H<M>,
	{ service: { name, internalAddress } }: ConnectProps,
) {
	const command = `folium query ${name}`;

	return h.dl.class("connect").children(
		internalAddress !== null && [
			h.dt("In this project"),
			h.dd(
				CopyLine(h, {
					key: internalAddress,
					props: { text: internalAddress },
				}),
			),
		],
		h.dt("In your terminal"),
		h.dd(CopyLine(h, { key: command, props: { text: command } })),
	);
}

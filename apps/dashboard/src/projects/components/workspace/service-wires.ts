import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import { getEdgePath } from "@foliumhq/ui/flow/get-edge-path";
import type { Html } from "effect/ui/html";

export type Wire = {
	id: string;
	from: FlowNode;
	to: FlowNode;
	isTraced: boolean;
	isDimmed: boolean;
};

export type ServiceWiresProps = {
	wires: ReadonlyArray<Wire>;
	tracedServiceId: string | null;
};

export function ServiceWires<M>(
	h: Html.H<M>,
	{ wires, tracedServiceId }: ServiceWiresProps,
) {
	return h.svg
		.class("wires")
		.attr("aria-hidden", "true")
		.children(
			h.defs(
				h.marker
					.id("wire-socket")
					.attrs({
						markerWidth: "8",
						markerHeight: "8",
						refX: "4",
						refY: "4",
						markerUnits: "userSpaceOnUse",
					})
					.children(h.circle.attrs({ cx: "4", cy: "4", r: "2.3" })),
			),
			wires.map(({ id, from, to, isTraced, isDimmed }) => {
				const path = getEdgePath(from, to);
				return h.g
					.key(id)
					.class("wire", isTraced && "traced", isDimmed && "dim")
					.children(
						h.path.attr("d", path),
						isTraced &&
							h.circle
								.key(`signal-${tracedServiceId}`)
								.class("signal")
								.style({ offsetPath: `path("${path}")` })
								.attr("r", "2.4"),
					);
			}),
		);
}

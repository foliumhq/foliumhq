import type { ProjectSummary } from "@foliumhq/api/project";
import { Icon } from "@foliumhq/ui/components/icon";
import type { Html } from "effect/ui/html";
import { serviceIcons } from "./canvas/service-icons";
import { ServiceWires } from "./canvas/service-wires";

const CARD = { width: 108, height: 34 };
const COLUMN_WIDTH = 132;
const ROW_HEIGHT = 66;

export type ProjectPreviewProps = {
	project: ProjectSummary;
};

export function ProjectPreview<M>(
	h: Html.H<M>,
	{ project: { services, connections } }: ProjectPreviewProps,
) {
	const nodes = new Map(
		services.map(({ id, position }) => [
			id,
			{
				id,
				...CARD,
				x: position.column * COLUMN_WIDTH,
				y: position.row * ROW_HEIGHT,
			},
		]),
	);
	const wires = connections.flatMap(({ from, to }) => {
		const fromNode = nodes.get(from);
		const toNode = nodes.get(to);
		if (fromNode === undefined || toNode === undefined) return [];
		return { id: `${from}-${to}`, from: fromNode, to: toNode, isTraced: false };
	});
	const xs = [...nodes.values()].map(({ x }) => x);
	const ys = [...nodes.values()].map(({ y }) => y);
	const left = Math.min(...xs);
	const top = Math.min(...ys);
	const width = Math.max(...xs) - left + CARD.width;
	const height = Math.max(...ys) - top + CARD.height;

	return h.div.class("project-preview").children(
		services.length > 0 &&
			h.svg
				.attrs({
					width: `${width}`,
					height: `${height}`,
					viewBox: `${left} ${top} ${width} ${height}`,
					"aria-hidden": "true",
				})
				.children(
					ServiceWires(h, { wires }),
					services.map(({ id, name, kind, status }) =>
						h.foreignObject
							.key(id)
							.attrs({
								x: `${nodes.get(id)?.x}`,
								y: `${nodes.get(id)?.y}`,
								width: `${CARD.width}`,
								height: `${CARD.height}`,
							})
							.children(
								h.div
									.class("preview-service")
									.attr("data-status", status)
									.children(
										Icon(h, { icon: serviceIcons[kind] }),
										h.span(name),
									),
							),
					),
				),
	);
}

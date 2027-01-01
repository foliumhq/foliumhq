import type { Project } from "@foliumhq/api/project";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import type { Html } from "effect/ui/html";
import { GitHub } from "#components/brand-icons";

export type ImportCardProps = {
	repoImport: Project["imports"][number];
	node: FlowNode;
};

export function ImportCard<M>(
	h: Html.H<M>,
	{ repoImport: { id, repo }, node }: ImportCardProps,
) {
	return h.div
		.key(id)
		.class("service-card import-card")
		.style({
			"--x": `${node.x}px`,
			"--y": `${node.y}px`,
			"--width": `${node.width}px`,
			"--height": `${node.height}px`,
		})
		.attr("role", "status")
		.children(
			h.span
				.class("service-name")
				.children(
					Icon(h, { icon: GitHub }),
					h.span.class("truncate").children(repo.split("/").at(-1)),
					StatusDot(h, { status: "pending", class: "ml-auto" }),
				),
			h.small(`Reading ${repo}`),
		);
}

import { Icon } from "@foliumhq/ui/components/icon";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import type { Html } from "effect/ui/html";
import { Server as ServerIcon } from "lucide";
import type { Server } from "#domain/projects/project";

export type ServerBoxProps = {
	server: Server;
	node: FlowNode;
};

export function ServerBox<M>(h: Html.H<M>, { server, node }: ServerBoxProps) {
	return h.div
		.key(node.id)
		.class("server-box")
		.style({
			"--x": `${node.x}px`,
			"--y": `${node.y}px`,
			"--width": `${node.width}px`,
			"--height": `${node.height}px`,
		})
		.children(
			Icon(h, { icon: ServerIcon }),
			server.name,
			h.small(server.provider),
			h.span(server.specs),
		);
}

import type { Service } from "@foliumhq/api/project";
import type { Server } from "@foliumhq/api/server";
import { Icon } from "@foliumhq/ui/components/icon";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import type { Html } from "effect/ui/html";
import { Check, Plus, Server as ServerIcon } from "lucide";

export type ServerMenuProps<M> = {
	service: Service;
	node: FlowNode;
	isAbove: boolean;
	servers: ReadonlyArray<Server>;
	onPressAutomatic: M;
	onPressServer: (serverId: string) => M;
	onPressAdd: M;
};

export function ServerMenu<M>(
	h: Html.H<M>,
	{
		service: { name, placement },
		node,
		isAbove,
		servers,
		onPressAutomatic,
		onPressServer,
		onPressAdd,
	}: ServerMenuProps<M>,
) {
	return h.div
		.key("server-menu")
		.class("card-menu nopan nowheel", isAbove && "above")
		.style({
			"--x": `${node.x}px`,
			"--y": `${isAbove ? node.y - 8 : node.y + node.height + 8}px`,
		})
		.attrs({ role: "group", "aria-label": `Servers for ${name}` })
		.children(
			h.button
				.class("menu-row")
				.attrs({ type: "button", "aria-pressed": `${placement.isAutomatic}` })
				.on("click", onPressAutomatic)
				.children(
					"Automatic",
					placement.isAutomatic && Icon(h, { icon: Check, class: "ml-auto" }),
				),
			servers.length > 0 && h.p.class("menu-label").children("Most free first"),
			servers
				.toSorted((a, b) => b.freePercent - a.freePercent)
				.map((server) => {
					const isPicked =
						!placement.isAutomatic && placement.serverIds.includes(server.id);
					return h.button
						.key(server.id)
						.class("menu-row")
						.attrs({ type: "button", "aria-pressed": `${isPicked}` })
						.on("click", onPressServer(server.id))
						.children(
							Icon(h, { icon: ServerIcon }),
							server.name,
							h.small(server.location),
							h.span
								.class("menu-detail")
								.children(`${Math.round(server.freePercent)}% free`),
							isPicked && Icon(h, { icon: Check }),
						);
				}),
			h.button
				.class("menu-row add")
				.attr("type", "button")
				.on("click", onPressAdd)
				.children(Icon(h, { icon: Plus }), "Add a server"),
		);
}

import type { Service } from "@foliumhq/protocol/deployment";
import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import type { Html } from "effect/ui/html";
import { Box, Pencil, Server } from "lucide";

const states = {
	live: { tone: "online", label: "Live" },
	failed: { tone: "failed", label: "Failed" },
	starting: { tone: "pending", label: "Starting" },
	queued: { tone: "pending", label: "Queued" },
	staged: { tone: "pending", label: "Staged" },
} as const;

function deploymentStatus({ desired, actual }: Service) {
	if (!desired) return "staged";
	return actual?.revision === desired.revision ? actual.status : "queued";
}

function Placement<M>(h: Html.H<M>, name: string) {
	return h.div
		.class("mt-1 flex items-center gap-1.5 text-xs text-muted-foreground")
		.children(
			Icon(h, { icon: Server, class: "size-3.5 shrink-0" }),
			h.span.class("truncate").children(name),
		);
}

export type ServiceCardProps<M> = {
	service: Service;
	node: FlowNode;
	disabled: boolean;
	serverNames: ReadonlyMap<string, string>;
	onConnect: M;
	onEdit: M;
	onDiscard: M;
	onDeploy: M;
};

export function ServiceCard<M>(
	h: Html.H<M>,
	{
		service,
		node,
		serverNames,
		onConnect,
		disabled,
		onEdit,
		onDiscard,
		onDeploy,
	}: ServiceCardProps<M>,
) {
	const { id, name, staged, desired, actual } = service;
	const state = states[deploymentStatus(service)];
	const active = actual?.active;
	const chooseServer = serverNames.size > 0;
	return h.article
		.key(id)
		.class("service")
		.attrs({ "data-flow-node": id, "aria-label": name })
		.style({
			left: `${node.x}px`,
			top: `${node.y}px`,
			width: `${node.width}px`,
		})
		.children(
			h.button
				.class("service-heading")
				.attr("type", "button")
				.attr("aria-label", `Edit ${name}`)
				.on("click", onEdit)
				.children(
					Icon(h, {
						icon: Box,
						class: "size-4 shrink-0 text-secondary-foreground",
					}),
					h.span.class("truncate text-[15px] font-medium").children(name),
					h.span
						.class(
							"ml-auto flex items-center gap-2 text-xs text-secondary-foreground",
						)
						.attr("role", "status")
						.children(StatusDot(h, { status: state.tone }), state.label),
					Icon(h, {
						icon: Pencil,
						class: "size-3.5 shrink-0 text-muted-foreground",
					}),
				),
			desired &&
				h.div
					.class("details")
					.children(
						h.p
							.class("truncate")
							.attr("title", desired.image)
							.children(desired.image, " · ", String(desired.port)),
						Placement(h, serverNames.get(desired.serverId) ?? "No server"),
						active &&
							h.code.children(
								active.revision !== desired.revision && "Previous · ",
								service.activeServerId &&
									service.activeServerId !== desired.serverId &&
									`${serverNames.get(service.activeServerId)} · `,
								`127.0.0.1:${active.port}`,
							),
					),
			staged &&
				h.div.class("draft").children(
					desired && h.span.class("text-warning").children("Staged"),
					h.p
						.class("truncate")
						.attr("title", staged.image)
						.children(staged.image, " · ", String(staged.port)),
					Placement(h, serverNames.get(staged.serverId ?? "") ?? "No server"),
					h.div.class("mt-3 flex justify-end gap-2").children(
						Button(h, {
							size: "sm",
							variant: "ghost",
							disabled,
							onPress: onDiscard,
						}).children("Discard"),
						staged.serverId
							? Button(h, { size: "sm", disabled, onPress: onDeploy }).children(
									"Deploy",
								)
							: Button(h, {
									size: "sm",
									disabled,
									onPress: chooseServer ? onEdit : onConnect,
								}).children(chooseServer ? "Choose server" : "Connect server"),
					),
				),
		);
}

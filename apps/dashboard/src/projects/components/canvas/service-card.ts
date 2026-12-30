import type { Service } from "@foliumhq/api/project";
import {
	getShownStatus,
	getPhaseStatus,
	getServiceDetail,
	phaseNames,
	type ServiceStatus,
} from "@foliumhq/api/service-status";
import { Icon } from "@foliumhq/ui/components/icon";
import {
	StatusDot,
	type StatusDotProps,
} from "@foliumhq/ui/components/status-dot";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import type { Html } from "effect/ui/html";
import { Server } from "lucide";
import type { ServerWait } from "#servers/get-server-wait";
import { serviceIcons } from "./service-icons";

const statusDots: Record<ServiceStatus, StatusDotProps | null> = {
	idle: null,
	build: { status: "pending", label: "Building" },
	deploy: { status: "pending", label: "Deploying" },
	start: { status: "pending", label: "Starting" },
	live: { status: "online", label: "Live" },
	offline: { status: "idle", label: "Offline" },
	failed: { status: "failed", label: "Failed" },
};

export type ServiceCardProps<M> = {
	service: Service;
	node: FlowNode;
	servers: string;
	serverWait: ServerWait;
	isSelected: boolean;
	isMenuOpen: boolean;
	onPress: M;
	onPressServers: M;
};

export function ServiceCard<M>(
	h: Html.H<M>,
	{
		service,
		node,
		servers,
		serverWait,
		isSelected,
		isMenuOpen,
		onPress,
		onPressServers,
	}: ServiceCardProps<M>,
) {
	const status = getShownStatus(service);
	const dot = statusDots[status];
	const needsServer = serverWait === "needed";
	const comingServer = needsServer ? null : serverWait;
	const placement = needsServer
		? "Needs a server"
		: (comingServer?.name ?? servers);

	return h.div
		.key(service.id)
		.class("service-card split", isSelected && "selected")
		.style({
			"--x": `${node.x}px`,
			"--y": `${node.y}px`,
			"--width": `${node.width}px`,
			"--height": `${node.height}px`,
		})
		.attrs({ "data-flow-node": service.id, "data-status": status })
		.children(
			h.button
				.class("card-open")
				.attrs({ type: "button", "aria-pressed": `${isSelected}` })
				.on("click", onPress)
				.children(
					service.previewUrl !== null &&
						h.img.class("card-preview").attrs({
							src: service.previewUrl,
							alt: "",
							draggable: "false",
						}),
					h.span
						.class("service-name")
						.children(
							Icon(h, { icon: serviceIcons[service.kind] }),
							h.span.class("truncate").children(service.name),
							dot !== null && StatusDot(h, { ...dot, class: "ml-auto" }),
						),
					h.small(
						comingServer !== null && status === "deploy"
							? `Waiting for ${comingServer.name}`
							: getServiceDetail(service),
					),
					h.span
						.class("card-steps")
						.attr("aria-hidden", "true")
						.children(
							phaseNames.map((phase) =>
								h.i
									.key(phase)
									.attr(
										"data-status",
										service.deployment === null
											? undefined
											: getPhaseStatus(service.deployment, phase),
									),
							),
						),
				),
			service.kind === "database"
				? h.span
						.class("placement", needsServer && "needed")
						.children(Icon(h, { icon: Server }), placement)
				: h.button
						.class("placement", needsServer && "needed")
						.attrs({
							type: "button",
							"aria-expanded": `${isMenuOpen}`,
							"aria-label": `Servers for ${service.name}`,
						})
						.on("click", onPressServers)
						.children(Icon(h, { icon: Server }), placement),
		);
}

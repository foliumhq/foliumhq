import { databaseHostNames } from "@foliumhq/api/hosting";
import type { Service } from "@foliumhq/api/project";
import {
	getShownStatus,
	getPhaseStatus,
	getServiceDetail,
	isHosted,
	type PhaseName,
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
import { HostLogo } from "../host-logo";
import { serviceIcons } from "./service-icons";

const statusDots: Record<ServiceStatus, StatusDotProps | null> = {
	idle: null,
	build: { status: "pending", label: "Building" },
	deploy: { status: "pending", label: "Deploying" },
	start: { status: "pending", label: "Starting" },
	moving: { status: "pending", label: "Moving" },
	live: { status: "online", label: "Live" },
	offline: { status: "idle", label: "Offline" },
	failed: { status: "failed", label: "Failed" },
};

const movePhases = {
	build: "creating",
	deploy: "copying",
	start: "switching",
} as const;

function getMovePhase({ hosting }: Service, phase: PhaseName) {
	if (hosting?.status === "leaving") return "done";
	const steps = Object.values(movePhases);
	const step = steps.findIndex((name) => name === hosting?.status);
	if (step === -1) return "pending";
	const own = steps.indexOf(movePhases[phase]);
	if (own === step) return "running";
	return own < step ? "done" : "pending";
}

export type ServiceCardProps<M> = {
	service: Service;
	node: FlowNode;
	servers: string;
	serverWait: ServerWait;
	canMove: boolean;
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
		canMove,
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
	const { hosting } = service;
	const place =
		hosting !== null && isHosted(service)
			? [HostLogo(h, { host: hosting.host }), databaseHostNames[hosting.host]]
			: [Icon(h, { icon: Server }), placement];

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
										status === "moving"
											? getMovePhase(service, phase)
											: service.deployment === null
												? undefined
												: getPhaseStatus(service.deployment, phase),
									),
							),
						),
				),
			!canMove
				? h.span.class("placement", needsServer && "needed").children(place)
				: h.button
						.class("placement", needsServer && "needed")
						.attrs({
							type: "button",
							"aria-expanded": `${isMenuOpen}`,
							"aria-label":
								service.kind === "database"
									? `Where ${service.name} runs`
									: `Servers for ${service.name}`,
						})
						.on("click", onPressServers)
						.children(place),
		);
}

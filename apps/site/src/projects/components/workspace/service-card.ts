import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import { Html } from "effect/ui/html";
import { Server } from "lucide";
import type { ReplicaState } from "#domain/deployments/rollout";
import type { Placement } from "#domain/projects/placement";
import type { ServiceStatus } from "#domain/projects/project";
import { serviceIcons } from "./service-icons";

export const ServiceCardRef = Html.ref("ServiceCard", "button");

const serviceStatusDot = {
	online: { status: "online", label: "Online" },
	deploying: { status: "pending", label: "Updating" },
	failed: { status: "failed", label: "Failed" },
} as const satisfies Record<ServiceStatus, unknown>;

const arrowDeltas = new Map([
	["ArrowUp", { x: 0, y: -16 }],
	["ArrowDown", { x: 0, y: 16 }],
	["ArrowLeft", { x: -16, y: 0 }],
	["ArrowRight", { x: 16, y: 0 }],
]);

export type ServiceCardProps<M> = {
	placement: Placement;
	node: FlowNode;
	replicaState: ReplicaState;
	isSelected: boolean;
	isDimmed: boolean;
	isHidden: boolean;
	isCovered: boolean;
	onPress: M;
	onEnter: M;
	onLeave: M;
	onPressArrow: (delta: { x: number; y: number }) => M | undefined;
};

export function ServiceCard<M>(
	h: Html.H<M>,
	{
		placement: { key, service, isReplica },
		node,
		replicaState,
		isSelected,
		isDimmed,
		isHidden,
		isCovered,
		onPress,
		onEnter,
		onLeave,
		onPressArrow,
	}: ServiceCardProps<M>,
) {
	const isUpdating =
		replicaState === "deploying" || replicaState === "checking";
	const detail = {
		steady: service.detail,
		deploying: "Deploying…",
		checking: "Checking health…",
		live: `${service.latestDeployment.commit} · Live`,
	}[replicaState];

	return h.button
		.key(key)
		.ref(ServiceCardRef.at(key))
		.class(
			"service-card",
			isUpdating && "updating",
			replicaState === "live" && "live",
			isDimmed && "dim",
			isReplica && "replica",
		)
		.style({
			"--x": `${node.x}px`,
			"--y": `${node.y}px`,
			"--width": `${node.width}px`,
			"--height": `${node.height}px`,
		})
		.attrs({
			type: "button",
			"data-flow-node": key,
			"aria-expanded": `${isSelected}`,
			"aria-controls": "service-inspector",
			inert: isHidden ? "" : undefined,
			tabindex: isCovered ? "-1" : undefined,
		})
		.on("click", onPress)
		.on("pointerenter", ({ pointerType }) =>
			pointerType === "touch" ? undefined : onEnter,
		)
		.on("pointerleave", onLeave)
		.on(
			"keydown",
			({ key }) => {
				const delta = arrowDeltas.get(key);
				return delta === undefined ? undefined : onPressArrow(delta);
			},
			{ preventDefault: true },
		)
		.children(
			h.span.class("service-name").children(
				Icon(h, { icon: serviceIcons[service.kind] }),
				service.name,
				StatusDot(h, {
					...serviceStatusDot[isUpdating ? "deploying" : service.status],
					class: "ml-auto",
				}),
			),
			h.small(detail),
			h.span
				.class("placement")
				.children(Icon(h, { icon: Server }), service.serverIds.join(" · ")),
		);
}

import type { FlowArgs } from "@foliumhq/ui/flow/attach-flow";
import { FlowPane, FlowViewport } from "@foliumhq/ui/flow/flow";
import { FlowControls } from "@foliumhq/ui/flow/flow-controls";
import { Mount } from "effect/ui";
import { Html, HtmlMount } from "effect/ui/html";
import { getReplicaState, type Rollout } from "#domain/deployments/rollout";
import type { Placement } from "#domain/projects/placement";
import type { Project } from "#domain/projects/project";
import type { CanvasCard, CanvasLayout, Screen } from "./canvas-layout";
import type { Grouping } from "./grouping";
import { ServerBox } from "./server-box";
import { ServiceCard } from "./service-card";
import { ServiceWires } from "./service-wires";

export const CanvasRef = Html.ref("ServiceCanvas", "div");
export const FlowRef = Html.ref("ServiceFlow", "div");

export type ServiceCanvasProps<M> = {
	project: Project;
	placements: ReadonlyArray<Placement>;
	layout: CanvasLayout;
	screen: Screen | null;
	rollout: Rollout | null;
	grouping: Grouping;
	interaction: FlowArgs["interaction"];
	selectedKey: string | null;
	tracedServiceId: string | null;
	isCompact: boolean;
	isRegrouping: boolean;
	onResize: (width: number) => M;
	onDragCard: (card: CanvasCard) => M;
	onDropCard: (card: CanvasCard) => M;
	onPressCard: (key: string) => M;
	onEnterCard: (serviceId: string) => M;
	onLeaveCard: M;
	onPressBackground: M;
	onZoomIn: M;
	onZoomOut: M;
	onFit: M;
};

export function ServiceCanvas<M>(
	h: Html.H<M>,
	{
		project,
		placements,
		layout: { cards, servers },
		screen,
		rollout,
		grouping,
		interaction,
		selectedKey,
		tracedServiceId,
		isCompact,
		isRegrouping,
		onResize,
		onDragCard,
		onDropCard,
		onPressCard,
		onEnterCard,
		onLeaveCard,
		onPressBackground,
		onZoomIn,
		onZoomOut,
		onFit,
	}: ServiceCanvasProps<M>,
) {
	const isByServer = grouping === "servers";
	const tracedConnections = project.connections.filter(
		({ from, to }) => from === tracedServiceId || to === tracedServiceId,
	);
	const litServiceIds = [
		tracedServiceId,
		...tracedConnections.flatMap(({ from, to }) => [from, to]),
	];
	const nodesByService = new Map(
		placements
			.filter(({ isReplica }) => !isReplica)
			.map(({ key, service }) => [service.id, cards.get(key)]),
	);
	const wires = project.connections.flatMap((connection) => {
		const from = nodesByService.get(connection.from);
		const to = nodesByService.get(connection.to);
		if (from === undefined || to === undefined) return [];
		const isTraced = tracedConnections.includes(connection);
		return {
			id: `${connection.from}-${connection.to}`,
			from,
			to,
			isTraced,
			isDimmed: tracedServiceId !== null && !isTraced,
		};
	});

	const viewport = FlowViewport(h).children(
		h.div
			.class("servers")
			.attr("aria-hidden", `${!isByServer}`)
			.children(
				servers.map(({ server, node }) => ServerBox(h, { server, node })),
			),
		ServiceWires(h, { wires, tracedServiceId }),
		placements.map((placement) => {
			const { key, service, server, isReplica } = placement;
			const node = cards.get(key);
			return (
				node !== undefined &&
				ServiceCard(h, {
					placement,
					node,
					replicaState: getReplicaState(rollout, service.id, server.id),
					isSelected: key === selectedKey,
					isDimmed:
						tracedServiceId !== null && !litServiceIds.includes(service.id),
					isHidden: isReplica && !isByServer,
					isCovered: isCompact && selectedKey !== null,
					onPress: onPressCard(key),
					onEnter: onEnterCard(service.id),
					onLeave: onLeaveCard,
					onPressArrow: (delta) =>
						isByServer
							? undefined
							: onDropCard({
									id: key,
									x: node.x + delta.x,
									y: node.y + delta.y,
								}),
				})
			);
		}),
	);

	return h.div
		.ref(CanvasRef)
		.class("canvas", isRegrouping && "regrouping")
		.attr("data-screen", screen ?? undefined)
		.onMount(HtmlMount.Size().pipe(Mount.map(({ width }) => onResize(width))))
		.children(
			screen === null
				? h.div.key("unmeasured").class("flow-pane").children(viewport)
				: FlowPane(h, {
						nodes: [
							...(isByServer ? servers.map(({ node }) => node) : []),
							...cards.values(),
						],
						layout: `${grouping}-${screen}`,
						interaction,
						isDraggable: !isByServer,
						onEvent: (event) =>
							event._tag === "Dragged" ? onDragCard(event) : onDropCard(event),
					})
						.key("flow")
						.ref(FlowRef)
						.on("click", onPressBackground)
						.children(viewport),
			screen !== null &&
				interaction !== "locked" &&
				FlowControls(h, {
					class: "canvas-controls",
					onZoomIn,
					onZoomOut,
					onFit,
				}),
		);
}

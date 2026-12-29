import type { Project, Service } from "@foliumhq/api/project";
import type { Server } from "@foliumhq/api/server";
import { isDeploying } from "@foliumhq/api/service-status";
import type { FlowArgs } from "@foliumhq/ui/flow/attach-flow";
import { FlowPane, FlowViewport } from "@foliumhq/ui/flow/flow";
import { FlowControls } from "@foliumhq/ui/flow/flow-controls";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import { Mount } from "effect/ui";
import { Html, HtmlMount } from "effect/ui/html";
import type { CanvasCard, Screen } from "./canvas-layout";
import { ServerMenu } from "./server-menu";
import { ServiceActions } from "./service-actions";
import { ServiceCard } from "./service-card";
import { ServiceWires } from "./service-wires";

export const FlowRef = Html.ref("ServiceFlow", "div");

export type ServiceCanvasProps<M> = {
	project: Project;
	servers: ReadonlyArray<Server>;
	cards: ReadonlyMap<string, FlowNode>;
	screen: Screen | null;
	interaction: FlowArgs["interaction"];
	selectedServiceId: string | null;
	menuServiceId: string | null;
	onResize: (width: number) => M;
	onDragCard: (card: CanvasCard) => M;
	onDropCard: (card: CanvasCard) => M;
	onPressCard: (serviceId: string) => M;
	onPressServers: (serviceId: string) => M;
	onPressAutomatic: M;
	onPressServer: (serverId: string) => M;
	onPressAddServer: M;
	onPressAddDomain: M;
	onPressVariables: M;
	onPressConnect: (databaseId: string) => M;
	onPressRedeploy: M;
	onPressBackground: M;
	onZoomIn: M;
	onZoomOut: M;
	onFit: M;
};

function getServerNames(
	{ placement }: Service,
	servers: ReadonlyArray<Server>,
) {
	if (placement.serverIds.length === 0) return "No server yet";
	return placement.serverIds
		.map((id) => servers.find((server) => server.id === id)?.name ?? id)
		.join(" · ");
}

export function ServiceCanvas<M>(
	h: Html.H<M>,
	{
		project,
		servers,
		cards,
		screen,
		interaction,
		selectedServiceId,
		menuServiceId,
		onResize,
		onDragCard,
		onDropCard,
		onPressCard,
		onPressServers,
		onPressAutomatic,
		onPressServer,
		onPressAddServer,
		onPressAddDomain,
		onPressVariables,
		onPressConnect,
		onPressRedeploy,
		onPressBackground,
		onZoomIn,
		onZoomOut,
		onFit,
	}: ServiceCanvasProps<M>,
) {
	const wires = project.connections.flatMap(({ from, to }) => {
		const fromNode = cards.get(from);
		const toNode = cards.get(to);
		if (fromNode === undefined || toNode === undefined) return [];
		return {
			id: `${from}-${to}`,
			from: fromNode,
			to: toNode,
			isTraced: from === selectedServiceId || to === selectedServiceId,
		};
	});
	const menuService = project.services.find(({ id }) => id === menuServiceId);
	const menuNode = cards.get(menuServiceId ?? "");
	const selected = project.services.find(({ id }) => id === selectedServiceId);
	const selectedNode = cards.get(selectedServiceId ?? "");
	const connectable = project.services.filter(
		({ id, kind }) =>
			kind === "database" &&
			selected?.kind !== "database" &&
			!project.connections.some(
				({ from, to }) => from === selectedServiceId && to === id,
			),
	);
	const rows = [...cards.values()].map(({ y }) => y);
	const lastRow = Math.max(...rows);
	const hasRoomAbove = lastRow > Math.min(...rows);

	const viewport = FlowViewport(h).children(
		ServiceWires(h, { wires }),
		project.services.map((service) => {
			const node = cards.get(service.id);
			return (
				node !== undefined &&
				ServiceCard(h, {
					service,
					node,
					servers: getServerNames(service, servers),
					isSelected: service.id === selectedServiceId,
					isMenuOpen: service.id === menuServiceId,
					onPress: onPressCard(service.id),
					onPressServers: onPressServers(service.id),
				})
			);
		}),
		menuService !== undefined &&
			menuNode !== undefined &&
			ServerMenu(h, {
				service: menuService,
				node: menuNode,
				isAbove: hasRoomAbove && menuNode.y === lastRow,
				servers,
				onPressAutomatic,
				onPressServer,
				onPressAdd: onPressAddServer,
			}),
		menuService === undefined &&
			selected !== undefined &&
			selectedNode !== undefined &&
			selected.deployment !== null &&
			(selected.kind !== "database" || !isDeploying(selected)) &&
			ServiceActions(h, {
				service: selected,
				node: selectedNode,
				isAbove: hasRoomAbove && selectedNode.y === lastRow,
				onAddDomain: onPressAddDomain,
				databases: connectable,
				onOpenVariables: onPressVariables,
				onConnect: onPressConnect,
				onRedeploy: onPressRedeploy,
			}),
	);

	return h.div
		.class("canvas")
		.attr("data-screen", screen ?? undefined)
		.onMount(HtmlMount.Size().pipe(Mount.map(({ width }) => onResize(width))))
		.children(
			screen === null
				? h.div.key("unmeasured").class("flow-pane").children(viewport)
				: FlowPane(h, {
						nodes: [...cards.values()],
						layout: screen,
						interaction,
						isDraggable: true,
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

import type { DatabaseHost } from "@foliumhq/api/hosting";
import type { HostOffer, Project, Service } from "@foliumhq/api/project";
import type { Server } from "@foliumhq/api/server";
import type { FlowArgs } from "@foliumhq/ui/flow/attach-flow";
import { FlowPane, FlowViewport } from "@foliumhq/ui/flow/flow";
import { FlowControls } from "@foliumhq/ui/flow/flow-controls";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import { Mount } from "effect/ui";
import { Html, HtmlMount } from "effect/ui/html";
import type { ServerWait } from "#servers/get-server-wait";
import type { CanvasCard, Screen } from "./canvas-layout";
import { PlaceMenu } from "./place-menu";
import { ServerMenu } from "./server-menu";
import { ServiceCard } from "./service-card";
import { ServiceWires } from "./service-wires";

export const FlowRef = Html.ref("ServiceFlow", "div");

export type ServiceCanvasProps<M> = {
	project: Project;
	servers: ReadonlyArray<Server>;
	serverWaits: ReadonlyMap<string, ServerWait>;
	offers: ReadonlyArray<HostOffer>;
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
	onPressHost: (host: DatabaseHost) => M;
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

function findOffers(
	{ source, hosting, isServing }: Service,
	offers: ReadonlyArray<HostOffer>,
) {
	const canMove =
		isServing && (hosting === null || hosting.status === "failed");
	return source._tag === "Database" && canMove
		? offers.filter(({ engine }) => engine === source.engine)
		: [];
}

export function ServiceCanvas<M>(
	h: Html.H<M>,
	{
		project,
		servers,
		serverWaits,
		offers,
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
		onPressHost,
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
					serverWait: serverWaits.get(service.id) ?? null,
					canMove:
						service.kind !== "database" ||
						findOffers(service, offers).length > 0,
					isSelected: service.id === selectedServiceId,
					isMenuOpen: service.id === menuServiceId,
					onPress: onPressCard(service.id),
					onPressServers: onPressServers(service.id),
				})
			);
		}),
		menuService !== undefined &&
			menuNode !== undefined &&
			menuService.kind === "database" &&
			PlaceMenu(h, {
				service: menuService,
				node: menuNode,
				isAbove: hasRoomAbove && menuNode.y === lastRow,
				servers: getServerNames(menuService, servers),
				offers: findOffers(menuService, offers),
				onPressCurrent: onPressServers(menuService.id),
				onPressHost,
			}),
		menuService !== undefined &&
			menuNode !== undefined &&
			menuService.kind !== "database" &&
			ServerMenu(h, {
				service: menuService,
				node: menuNode,
				isAbove: hasRoomAbove && menuNode.y === lastRow,
				servers,
				onPressAutomatic,
				onPressServer,
				onPressAdd: onPressAddServer,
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

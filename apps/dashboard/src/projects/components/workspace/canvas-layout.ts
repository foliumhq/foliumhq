import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import { Schema } from "effect";
import type { Placement } from "#domain/projects/placement";
import type { CanvasPosition, Project, Server } from "#domain/projects/project";
import type { Grouping } from "./grouping";

export const Screen = Schema.Literals(["phone", "tablet", "desktop"]);
export type Screen = typeof Screen.Type;

type CardGrid = {
	card: { width: number; height: number };
	columnWidth: number;
	rowHeight: number;
};

type ServerGrid = {
	card: { width: number; height: number };
	serverPitch: number;
	slotPitch: number;
	header: number;
	padding: number;
};

const cardGrids: Record<Screen, CardGrid> = {
	desktop: {
		card: { width: 252, height: 114 },
		columnWidth: 358,
		rowHeight: 189,
	},
	tablet: {
		card: { width: 196, height: 114 },
		columnWidth: 232,
		rowHeight: 184,
	},
	phone: {
		card: { width: 148, height: 92 },
		columnWidth: 142,
		rowHeight: 168,
	},
};

const serverGrids: Record<Screen, ServerGrid> = {
	desktop: {
		card: { width: 286, height: 66 },
		serverPitch: 354,
		slotPitch: 90,
		header: 58,
		padding: 26,
	},
	tablet: {
		card: { width: 176, height: 64 },
		serverPitch: 216,
		slotPitch: 86,
		header: 52,
		padding: 14,
	},
	phone: {
		card: { width: 98, height: 44 },
		serverPitch: 134,
		slotPitch: 106,
		header: 48,
		padding: 14,
	},
};

export function getScreen(canvasWidth: number): Screen {
	if (canvasWidth < 560) return "phone";
	return canvasWidth < 900 ? "tablet" : "desktop";
}

export const CanvasCard = Schema.Struct({
	id: Schema.String,
	x: Schema.Finite,
	y: Schema.Finite,
});
export type CanvasCard = typeof CanvasCard.Type;

export type CanvasLayout = {
	cards: ReadonlyMap<string, FlowNode>;
	servers: ReadonlyArray<{ server: Server; node: FlowNode }>;
};

function getCardsByService(
	placements: ReadonlyArray<Placement>,
	screen: Screen,
): Map<string, FlowNode> {
	const { card, columnWidth, rowHeight } = cardGrids[screen];
	return new Map(
		placements.map(({ key, service: { position } }) => {
			const alongColumns = position.column * columnWidth;
			const alongRows = position.row * rowHeight;
			return [
				key,
				{
					id: key,
					x: screen === "phone" ? alongRows : alongColumns,
					y: screen === "phone" ? alongColumns : alongRows,
					...card,
				},
			];
		}),
	);
}

function getServersLayout(
	project: Project,
	placements: ReadonlyArray<Placement>,
	screen: Screen,
): CanvasLayout {
	const { card, serverPitch, slotPitch, header, padding } = serverGrids[screen];
	const isStacked = screen === "phone";
	const lastSlot = Math.max(2, ...placements.map(({ slot }) => slot));
	const slotsLength = lastSlot * slotPitch;

	return {
		servers: project.servers.map((server, index) => ({
			server,
			node: {
				id: server.id,
				x: isStacked ? 0 : index * serverPitch,
				y: isStacked ? index * serverPitch : 0,
				width: card.width + padding * 2 + (isStacked ? slotsLength : 0),
				height: header + card.height + padding + (isStacked ? 0 : slotsLength),
			},
		})),
		cards: new Map(
			placements.map(({ key, serverIndex, slot }) => [
				key,
				{
					id: key,
					x:
						padding +
						(isStacked ? slot * slotPitch : serverIndex * serverPitch),
					y:
						header + (isStacked ? serverIndex * serverPitch : slot * slotPitch),
					...card,
				},
			]),
		),
	};
}

export function getCanvasLayout(
	project: Project,
	placements: ReadonlyArray<Placement>,
	grouping: Grouping,
	screen: Screen,
	draggedCard: CanvasCard | null,
): CanvasLayout {
	const byServer = getServersLayout(project, placements, screen);
	if (grouping === "servers") return byServer;
	const cards = getCardsByService(placements, screen);
	const dragged = cards.get(draggedCard?.id ?? "");
	if (dragged !== undefined)
		cards.set(dragged.id, { ...dragged, ...draggedCard });
	return { ...byServer, cards };
}

export function getCanvasPosition(
	{ x, y }: { x: number; y: number },
	screen: Screen,
): CanvasPosition {
	const { columnWidth, rowHeight } = cardGrids[screen];
	return screen === "phone"
		? { column: y / columnWidth, row: x / rowHeight }
		: { column: x / columnWidth, row: y / rowHeight };
}

import { getFreeColumn } from "@foliumhq/api/get-free-column";
import type { CanvasPosition, Project, Service } from "@foliumhq/api/project";
import type { FlowNode } from "@foliumhq/ui/flow/flow-node";
import { Schema } from "effect";

export const Screen = Schema.Literals(["phone", "tablet", "desktop"]);
export type Screen = typeof Screen.Type;

type CardGrid = {
	card: { width: number; height: number };
	columnWidth: number;
	rowHeight: number;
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
		card: { width: 148, height: 104 },
		columnWidth: 142,
		rowHeight: 168,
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

function getGrid(services: ReadonlyArray<Service>, screen: Screen) {
	const grid = cardGrids[screen];
	const hasPreviews = services.some(({ previewUrl }) => previewUrl !== null);
	const previewHeight =
		hasPreviews && screen !== "phone" ? (grid.card.width * 9) / 16 : 0;
	return {
		...grid,
		previewHeight,
		rowHeight: grid.rowHeight + previewHeight,
	};
}

function getPlace(
	{ column, row }: CanvasPosition,
	{ columnWidth, rowHeight }: Pick<CardGrid, "columnWidth" | "rowHeight">,
	screen: Screen,
) {
	return screen === "phone"
		? { x: row * rowHeight, y: column * columnWidth }
		: { x: column * columnWidth, y: row * rowHeight };
}

export function getCards(
	services: ReadonlyArray<Service>,
	screen: Screen,
	draggedCard: CanvasCard | null,
): ReadonlyMap<string, FlowNode> {
	const grid = getGrid(services, screen);
	const { card, previewHeight } = grid;
	return new Map(
		services.map(({ id, position, previewUrl }) => [
			id,
			{
				id,
				width: card.width,
				height: card.height + (previewUrl === null ? 0 : previewHeight),
				...(draggedCard?.id === id
					? draggedCard
					: getPlace(position, grid, screen)),
			},
		]),
	);
}

export function getImportCards(
	{ services, imports }: Project,
	screen: Screen,
): ReadonlyMap<string, FlowNode> {
	const grid = getGrid(services, screen);
	const firstColumn = getFreeColumn(
		services.map(({ position }) => position.column),
	);
	return new Map(
		imports
			.filter(({ status }) => status === "reading")
			.map(({ id }, index) => [
				id,
				{
					id,
					...grid.card,
					...getPlace({ column: firstColumn + index, row: 0 }, grid, screen),
				},
			]),
	);
}

export function getCanvasPosition(
	{ x, y }: { x: number; y: number },
	services: ReadonlyArray<Service>,
	screen: Screen,
): CanvasPosition {
	const { columnWidth, rowHeight } = getGrid(services, screen);
	return screen === "phone"
		? { column: y / columnWidth, row: x / rowHeight }
		: { column: x / columnWidth, row: y / rowHeight };
}

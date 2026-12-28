import { expect, test } from "bun:test";
import { getPlacements } from "#domain/projects/placement";
import { demoProject } from "#projects/services/demo-project";
import { getCanvasLayout, getCanvasPosition, Screen } from "./canvas-layout";

const placements = getPlacements(demoProject);

test.each([...Screen.literals])(
	"a card dropped on a %s keeps its place",
	(screen) => {
		const { cards } = getCanvasLayout(
			demoProject,
			placements,
			"services",
			screen,
			{ id: "redis@app-2", x: 71, y: 284 },
		);
		const redis = cards.get("redis@app-2");
		const position = getCanvasPosition({ x: 71, y: 284 }, screen);
		const moved = {
			...demoProject,
			services: demoProject.services.map((service) =>
				service.id === "redis" ? { ...service, position } : service,
			),
		};
		const saved = getCanvasLayout(
			moved,
			getPlacements(moved),
			"services",
			screen,
			null,
		).cards.get("redis@app-2");

		expect(redis).toMatchObject({ x: 71, y: 284 });
		expect(saved?.x).toBeCloseTo(71);
		expect(saved?.y).toBeCloseTo(284);
	},
);

test.each([...Screen.literals])(
	"every card fits inside its server on a %s",
	(screen) => {
		const { cards, servers } = getCanvasLayout(
			demoProject,
			placements,
			"servers",
			screen,
			null,
		);

		for (const { key, server } of placements) {
			const card = cards.get(key);
			const box = servers.find((box) => box.server.id === server.id)?.node;
			if (card === undefined || box === undefined) throw new Error(key);
			expect(card.x).toBeGreaterThan(box.x);
			expect(card.y).toBeGreaterThan(box.y);
			expect(card.x + card.width).toBeLessThan(box.x + box.width);
			expect(card.y + card.height).toBeLessThan(box.y + box.height);
		}
	},
);

import { expect, test } from "bun:test";
import { demoState } from "#api/services/demo-state";
import { getCanvasPosition, getCards, Screen } from "./canvas-layout";

const services = demoState.projects
	.flatMap(({ services }) => services)
	.map((service) =>
		service.kind === "site"
			? { ...service, previewUrl: "/site.webp" }
			: service,
	);
const id = "storefront-redis";

test.each([...Screen.literals])(
	"a card dropped on a %s keeps its place",
	(screen) => {
		const position = getCanvasPosition({ x: 71, y: 284 }, services, screen);
		const saved = getCards(
			services.map((service) =>
				service.id === id ? { ...service, position } : service,
			),
			screen,
			null,
		).get(id);

		expect(saved?.x).toBeCloseTo(71);
		expect(saved?.y).toBeCloseTo(284);
	},
);

import { expect, test } from "bun:test";
import { findApps } from "./find-apps";

test("a monorepo becomes one service per app, and tools and libraries are left out", () => {
	const apps = findApps(
		"foliumhq/foliumhq",
		["bun.lock", "package.json"],
		[
			{ directory: "", json: { scripts: { build: "turbo run build" } } },
			{
				directory: "apps/dashboard",
				json: {
					name: "dashboard",
					scripts: { build: "vite build" },
					dependencies: { effect: "4" },
					devDependencies: { vite: "8" },
				},
			},
			{
				directory: "apps/server",
				json: {
					name: "server",
					scripts: { build: "bun build", start: "bun dist/main.js" },
					dependencies: { effect: "4" },
				},
			},
			{
				directory: "apps/web",
				json: { name: "web", scripts: { deploy: "wrangler deploy" } },
			},
			{
				directory: "packages/ui",
				json: { name: "@foliumhq/ui", dependencies: { effect: "4" } },
			},
		],
	);

	expect(apps).toEqual([
		{
			name: "site",
			kind: "site",
			directory: "apps/dashboard",
			summary: "Vite on Bun",
			plan: {
				buildCommand: "bun run --filter dashboard build",
				startCommand: null,
				outputDirectory: "apps/dashboard/dist",
			},
		},
		{
			name: "api",
			kind: "api",
			directory: "apps/server",
			summary: "Effect on Bun",
			plan: {
				buildCommand: "bun run --filter server build",
				startCommand: "bun run --filter server start",
				outputDirectory: null,
			},
		},
	]);
});

import { expect, test } from "bun:test";
import { parseRepo } from "@foliumhq/api/parse-repo";
import { findApps, type Package } from "./find-apps";

const packages: ReadonlyArray<Package> = [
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
];

test("a monorepo becomes one service per app, and tools and libraries are left out", () => {
	const apps = findApps(
		"foliumhq/foliumhq",
		["bun.lock", "package.json"],
		packages,
		null,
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

test("a folder's address deploys only its app, even when the repo has a Dockerfile", () => {
	const parsed = parseRepo(
		"https://github.com/foliumhq/foliumhq/tree/main/apps/dashboard",
	);
	expect(parsed).toEqual({
		repo: "foliumhq/foliumhq",
		directory: "apps/dashboard",
	});

	const files = ["bun.lock", "Dockerfile", "package.json"];
	const dashboard = packages.filter(
		({ directory }) => directory === "apps/dashboard",
	);
	const [app] = findApps(
		"foliumhq/foliumhq",
		files,
		dashboard,
		"apps/dashboard",
	);
	expect(app?.plan.outputDirectory).toBe("apps/dashboard/dist");
	const [whole] = findApps("foliumhq/foliumhq", files, packages, null);
	expect(whole?.summary).toBe("Dockerfile");
});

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

test("a framework that renders on the server isn't served as static files", () => {
	const nuxt: Package = {
		directory: "",
		json: { scripts: { build: "nuxt build" }, dependencies: { nuxt: "4" } },
	};
	const svelte: Package = {
		directory: "apps/shop",
		json: {
			name: "shop",
			scripts: { build: "vite build" },
			devDependencies: {
				vite: "8",
				"@sveltejs/kit": "2",
				"@sveltejs/adapter-auto": "10",
			},
		},
	};
	const getPlan = (app: Package) =>
		findApps("ana/shop", ["pnpm-lock.yaml"], [app], null)[0]?.plan;

	expect(getPlan(nuxt)).toEqual({
		buildCommand: null,
		startCommand: "node ./.output/server/index.mjs",
		outputDirectory: null,
	});
	const devDependencies = { "@sveltejs/adapter-static": "4" };
	const prerendered = {
		...svelte,
		json: {
			...svelte.json,
			devDependencies: { ...svelte.json.devDependencies, ...devDependencies },
		},
	};
	expect(getPlan(prerendered)?.outputDirectory).toBe("apps/shop/build");
	expect(getPlan(svelte)).toEqual({
		buildCommand: "GCP_BUILDPACKS=1 pnpm --filter shop run build",
		startCommand: "node apps/shop/build/index.js",
		outputDirectory: null,
	});
});

test("a folder's address deploys only its app, even when the repo has a Dockerfile", () => {
	const parsed = parseRepo(
		"https://github.com/foliumhq/foliumhq/tree/main/apps/dashboard",
	);
	expect(parsed).toEqual({
		repo: "foliumhq/foliumhq",
		tree: "main/apps/dashboard",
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

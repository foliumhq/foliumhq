import { expect, test } from "bun:test";
import { parseRepo } from "@foliumhq/api/parse-repo";
import { findApps } from "./find-apps";

type Packages = ReadonlyArray<{
	readonly directory: string;
	readonly json: object;
}>;

const readApps = (
	repo: string,
	files: ReadonlyArray<string>,
	packages: Packages,
	folder: string | null = null,
) => {
	const texts = packages.map(({ directory, json }) => ({
		path: directory === "" ? "package.json" : `${directory}/package.json`,
		text: JSON.stringify(json),
	}));
	const paths = texts.map(({ path }) => path);
	return findApps({ repo, folder, files: [...files, ...paths], texts });
};

const packages: Packages = [
	{
		directory: "",
		json: {
			workspaces: ["apps/*", "packages/*"],
			scripts: { build: "turbo run build" },
		},
	},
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
	const apps = readApps("foliumhq/foliumhq", ["bun.lock"], packages);

	expect(apps).toEqual([
		{
			name: "site",
			kind: "site",
			directory: "apps/dashboard",
			summary: "Vite on Bun",
			plan: {
				directory: "",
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
				directory: "",
				buildCommand: "bun run --filter server build",
				startCommand: "bun run --filter server start",
				outputDirectory: null,
			},
		},
	]);
});

test("a framework that renders on the server isn't served as static files", () => {
	const svelte = {
		name: "shop",
		scripts: { build: "vite build" },
		devDependencies: {
			vite: "8",
			"@sveltejs/kit": "2",
			"@sveltejs/adapter-auto": "10",
		},
	};
	const getPlan = (json: object) =>
		readApps(
			"ana/shop",
			["pnpm-lock.yaml"],
			[
				{ directory: "", json: { workspaces: ["apps/*"] } },
				{ directory: "apps/shop", json },
			],
		)[0]?.plan;

	const devDependencies = { "@sveltejs/adapter-static": "4" };
	const prerendered = {
		...svelte,
		devDependencies: { ...svelte.devDependencies, ...devDependencies },
	};
	expect(getPlan(prerendered)?.outputDirectory).toBe("apps/shop/build");
	expect(getPlan(svelte)).toEqual({
		directory: "",
		buildCommand: "GCP_BUILDPACKS=1 pnpm --filter shop... run build",
		startCommand: "node apps/shop/build/index.js",
		outputDirectory: null,
	});
});

test("an app outside a workspace builds in its own folder, next to a root in another language", () => {
	const web = {
		name: "web",
		scripts: { build: "vite build" },
		devDependencies: { vite: "8" },
	};
	const apps = readApps(
		"ana/game",
		["Cargo.toml", "web/bun.lock"],
		[{ directory: "web", json: web }],
	);
	const plan = {
		buildCommand: null,
		startCommand: null,
		outputDirectory: null,
	};

	expect(apps.map(({ summary, plan }) => ({ summary, plan }))).toEqual([
		{ summary: "Rust", plan: { ...plan, directory: "" } },
		{ summary: "Vite on Bun", plan: { ...plan, directory: "web" } },
	]);
});

test("the libraries an app uses are built before it, deepest first", () => {
	const build = { build: "tsc" };
	const uses = (name: string) => ({ dependencies: { [name]: "workspace:*" } });
	const [app] = readApps(
		"ana/shop",
		["package-lock.json"],
		[
			{ directory: "", json: { workspaces: ["apps/*", "packages/*"] } },
			{
				directory: "apps/web",
				json: { name: "web", scripts: { ...build, start: "a" }, ...uses("ui") },
			},
			{
				directory: "packages/ui",
				json: { name: "ui", scripts: build, ...uses("core") },
			},
			{
				directory: "packages/core",
				json: { name: "core", scripts: build, ...uses("ui") },
			},
		],
	);
	expect(app?.plan.buildCommand).toBe(
		"npm run build --workspace=core && npm run build --workspace=ui && npm run build --workspace=web",
	);
});

test("a root app isn't lost next to its libraries or a backend in another language", () => {
	const json = {
		workspaces: ["packages/*"],
		scripts: { start: "node server.js" },
		dependencies: { express: "5" },
	};
	const apps = readApps(
		"ana/shop",
		["api/go.mod"],
		[
			{ directory: "", json },
			{ directory: "packages/ui", json: { name: "ui" } },
		],
	);
	expect(apps.map(({ summary }) => summary)).toEqual(["Express on Node", "Go"]);
});

test("a folder's address deploys only its app, even when the repo has a Dockerfile", () => {
	const parsed = parseRepo(
		"https://github.com/foliumhq/foliumhq/tree/main/apps/dashboard",
	);
	expect(parsed).toEqual({
		repo: "foliumhq/foliumhq",
		tree: "main/apps/dashboard",
	});

	const files = ["bun.lock", "Dockerfile"];
	const [app] = readApps(
		"foliumhq/foliumhq",
		files,
		packages,
		"apps/dashboard",
	);
	expect(app?.plan.outputDirectory).toBe("apps/dashboard/dist");
	const [whole] = readApps("foliumhq/foliumhq", files, packages);
	expect(whole?.summary).toBe("Dockerfile");
});

import type { ServiceKind } from "@foliumhq/api/project";
import { Schema } from "effect";
import type { App } from "./app";

const Names = Schema.Record(Schema.String, Schema.String);

export const PackageJson = Schema.fromJsonString(
	Schema.Struct({
		name: Schema.optional(Schema.String),
		packageManager: Schema.optional(Schema.String),
		scripts: Schema.optional(Names),
		dependencies: Schema.optional(Names),
		devDependencies: Schema.optional(Names),
	}),
);

export type Package = {
	readonly directory: string;
	readonly json: typeof PackageJson.Type;
};

const frameworks: ReadonlyArray<{
	readonly dependency: string;
	readonly label: string;
	readonly kind: ServiceKind;
}> = [
	{ dependency: "next", label: "Next.js", kind: "site" },
	{ dependency: "nuxt", label: "Nuxt", kind: "site" },
	{ dependency: "astro", label: "Astro", kind: "site" },
	{ dependency: "vite", label: "Vite", kind: "site" },
	{ dependency: "hono", label: "Hono", kind: "api" },
	{ dependency: "elysia", label: "Elysia", kind: "api" },
	{ dependency: "fastify", label: "Fastify", kind: "api" },
	{ dependency: "express", label: "Express", kind: "api" },
	{ dependency: "effect", label: "Effect", kind: "api" },
];

const runScript = {
	bun: (name: string, script: string) => `bun run --filter ${name} ${script}`,
	pnpm: (name: string, script: string) => `pnpm --filter ${name} run ${script}`,
	yarn: (name: string, script: string) =>
		`yarn workspace ${name} run ${script}`,
	npm: (name: string, script: string) =>
		`npm run ${script} --workspace=${name}`,
};
type PackageManager = keyof typeof runScript;

const lockfiles: Record<string, PackageManager> = {
	"bun.lock": "bun",
	"bun.lockb": "bun",
	"pnpm-lock.yaml": "pnpm",
	"yarn.lock": "yarn",
};

const findFramework = ({ dependencies, devDependencies }: Package["json"]) => {
	const installed = { ...devDependencies, ...dependencies };
	return frameworks.find(({ dependency }) => installed[dependency]);
};

const getLastPart = (path: string) => path.split("/").at(-1) ?? path;

export const findApps = (
	repo: string,
	files: ReadonlyArray<string>,
	packages: ReadonlyArray<Package>,
	folder: string | null,
): ReadonlyArray<App> => {
	const repoName = getLastPart(repo).toLowerCase();
	const wholeRepo = {
		name: repoName,
		kind: "api",
		directory: "",
		plan: { buildCommand: null, startCommand: null, outputDirectory: null },
	} as const;
	if (folder === null && files.includes("Dockerfile")) {
		return [{ ...wholeRepo, summary: "Dockerfile" }];
	}
	if (folder === null && packages.length === 0) {
		return [{ ...wholeRepo, summary: "Detected when it builds" }];
	}

	const lockfile = files.find((file) => file in lockfiles) ?? "";
	const manager = lockfiles[lockfile] ?? "npm";
	const runtime = manager === "bun" ? "Bun" : "Node";

	const apps = packages.flatMap(({ directory, json }) => {
		const { name = "", scripts = {} } = json;
		const framework = findFramework({ ...json });
		const isStatic = framework?.kind === "site" && !scripts.start;
		const isApp = scripts.start !== undefined || (isStatic && scripts.build);
		if (!isApp) return [];

		const run = (script: string) =>
			directory === "" || scripts[script] === undefined
				? null
				: runScript[manager](name, script);
		const app: App = {
			name: getLastPart(directory) || repoName,
			kind: framework?.kind ?? "api",
			directory,
			summary: `${framework?.label ?? "JavaScript"} on ${runtime}`,
			plan: {
				buildCommand: run("build"),
				startCommand: run("start"),
				outputDirectory: isStatic
					? [directory, "dist"].filter(Boolean).join("/")
					: null,
			},
		};
		return [app];
	});
	if (folder !== null) {
		return apps.filter(({ directory }) => directory === folder);
	}
	const members = apps.filter(({ directory }) => directory !== "");
	const found = members.length === 0 ? apps : members;
	if (found.length < 2) return found;

	return found.map((app) => {
		const isOnlyOne =
			found.filter(({ kind }) => kind === app.kind).length === 1;
		return isOnlyOne ? { ...app, name: app.kind } : app;
	});
};

import type { ServiceKind } from "@foliumhq/api/project";
import type { App } from "./app";
import { findWorkspace, type Package, readPackages } from "./packages";
import { findManager, planMember } from "./plan-member";

export type RepoFiles = {
	readonly repo: string;
	readonly folder: string | null;
	readonly files: ReadonlyArray<string>;
	readonly texts: ReadonlyArray<{
		readonly path: string;
		readonly text: string;
	}>;
};

export type ChosenApp = {
	readonly directory: string;
	readonly packages: ReadonlyArray<string>;
};

const frameworks: ReadonlyArray<{
	readonly dependency: string;
	readonly label: string;
	readonly kind: ServiceKind;
}> = [
	{ dependency: "next", label: "Next.js", kind: "site" },
	{ dependency: "nuxt", label: "Nuxt", kind: "site" },
	{ dependency: "@sveltejs/kit", label: "SvelteKit", kind: "site" },
	{
		dependency: "@tanstack/react-start",
		label: "TanStack Start",
		kind: "site",
	},
	{ dependency: "astro", label: "Astro", kind: "site" },
	{ dependency: "vite", label: "Vite", kind: "site" },
	{ dependency: "hono", label: "Hono", kind: "api" },
	{ dependency: "elysia", label: "Elysia", kind: "api" },
	{ dependency: "fastify", label: "Fastify", kind: "api" },
	{ dependency: "express", label: "Express", kind: "api" },
	{ dependency: "effect", label: "Effect", kind: "api" },
];

const languages: ReadonlyArray<readonly [string, string]> = [
	["composer.json", "PHP"],
	["go.mod", "Go"],
	["pom.xml", "Java"],
	["build.gradle", "Java"],
	["Cargo.toml", "Rust"],
	["Gemfile", "Ruby"],
	["mix.exs", "Elixir"],
	["pyproject.toml", "Python"],
	["requirements.txt", "Python"],
];

const getLastPart = (path: string) => path.split("/").at(-1) ?? path;

const getFolder = (path: string) => path.split("/").slice(0, -1).join("/");

const joinPath = (folder: string, name: string) =>
	folder === "" ? name : `${folder}/${name}`;

const isExample = (path: string) =>
	/(^|\/)(examples?|tests?|e2e|fixtures|node_modules)\//.test(path);

const findFramework = ({ json }: Package) => {
	const installed = { ...json.devDependencies, ...json.dependencies };
	return frameworks.find(({ dependency }) => installed[dependency]);
};

const isRunnable = (app: Package) => {
	const { start, build } = app.json.scripts ?? {};
	return (
		start !== undefined ||
		(build !== undefined && findFramework(app)?.kind === "site")
	);
};

const guessDirectories = (
	files: ReadonlyArray<string>,
	packages: ReadonlyArray<Package>,
): ReadonlyArray<string> => {
	const isWorkspace = packages.some(
		({ directory, members }) => directory === "" && members.length > 0,
	);
	const inJavaScript = packages
		.filter((app) => !isExample(`${app.directory}/`) && isRunnable(app))
		.map(({ directory }) => directory)
		.filter((directory) => directory !== "" || !isWorkspace);
	const inOtherLanguages = files
		.filter((file) => /^([^/]+\/){0,3}[^/]+$/.test(file) && !isExample(file))
		.filter((file) => languages.some(([name]) => name === getLastPart(file)))
		.map(getFolder)
		.filter((directory) => directory !== "" || !isWorkspace);

	const hasRoot = [...inJavaScript, ...inOtherLanguages].includes("");
	const others = inOtherLanguages.filter(
		(directory) =>
			!inOtherLanguages.some((other) => directory.startsWith(`${other}/`)),
	);
	const found = new Set([...(hasRoot ? [""] : others), ...inJavaScript]);
	return found.size === 0 ? [""] : [...found];
};

export const findApps = (
	{ repo, folder, files, texts }: RepoFiles,
	chosen: ReadonlyArray<ChosenApp> = [],
): ReadonlyArray<App> => {
	const repoName = getLastPart(repo).toLowerCase();
	const packages = readPackages(texts);

	const planApp = (directory: string): App => {
		const app = packages.find((json) => json.directory === directory);
		const workspace = app && findWorkspace(app, packages);
		const framework = app && findFramework(app);
		const manager = app && findManager(files, workspace ?? app);
		const language = languages.find(([name]) =>
			files.includes(joinPath(directory, name)),
		);
		const label = framework?.label ?? "JavaScript";
		const summary =
			language?.[1] ??
			(app === undefined
				? "Detected when it builds"
				: `${label} on ${manager === "bun" ? "Bun" : "Node"}`);
		const isDockerfile =
			workspace === undefined &&
			files.includes(joinPath(directory, "Dockerfile"));
		return {
			name: getLastPart(directory) || repoName,
			kind: framework?.kind ?? "api",
			directory,
			summary: isDockerfile ? "Dockerfile" : summary,
			plan:
				app !== undefined && workspace !== undefined && manager !== undefined
					? planMember(app, workspace, manager)
					: {
							directory,
							buildCommand: null,
							startCommand: null,
							outputDirectory: null,
						},
		};
	};

	if (folder !== null) {
		const exists = files.some((file) => file.startsWith(`${folder}/`));
		return exists ? [planApp(folder)] : [];
	}
	if (files.includes("Dockerfile")) {
		return [{ ...planApp(""), kind: "api" }];
	}

	const found =
		chosen.length === 0
			? guessDirectories(files, packages).map(planApp)
			: chosen.map(({ directory, packages }) => {
					const app = planApp(directory);
					return { ...app, plan: { ...app.plan, packages } };
				});
	if (found.length < 2) return found;

	return found.map((app) => {
		const isOnlyOne =
			found.filter(({ kind }) => kind === app.kind).length === 1;
		return isOnlyOne ? { ...app, name: app.kind } : app;
	});
};

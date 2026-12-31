import type { ServiceKind } from "@foliumhq/api/project";
import type { App } from "./app";
import { type Package, readPackages } from "./packages";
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
	/(^|\/)(examples?|tests?|e2e|fixtures|scripts|node_modules)\//.test(path);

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

const runsOtherPackages = (
	{ json }: Package,
	packages: ReadonlyArray<Package>,
) => {
	const { start, build = "" } = json.scripts ?? {};
	const script = start ?? build;
	if (
		/\b(turbo|nx|lerna|moon|concurrently|workspaces?|recursive)\b|--filter|\bpnpm -r /.test(
			script,
		)
	) {
		return true;
	}
	const targets = new Set(
		[
			...script.matchAll(
				/(?:\bcd|--cwd|--prefix| -[CFw])[ =]["']?(?:\.\/)?([^\s"']+)/g,
			),
		].map(([, target = ""]) => target.replace(/\/$/, "")),
	);
	return packages.some(
		({ directory, json: { name = "" } }) =>
			directory !== "" && (targets.has(directory) || targets.has(name)),
	);
};

const holdsNoApp = (path: string) =>
	/(^|\/)(\.[^/]+|docker|deploy|build|infra|packaging)\//.test(path);

const MAX_APPS = 50;
const MAX_CONFIG_LENGTH = 20_000;

const guessDirectories = (
	files: ReadonlyArray<string>,
	packages: ReadonlyArray<Package>,
): ReadonlyArray<string> => {
	const nearby = files.filter(
		(file) => /^([^/]+\/){0,3}[^/]+$/.test(file) && !isExample(file),
	);
	const inJavaScript = packages
		.filter((app) => !isExample(`${app.directory}/`) && isRunnable(app))
		.filter(
			(app) => app.members.length === 0 || !runsOtherPackages(app, packages),
		)
		.map(({ directory }) => directory);
	const isWorkspace = packages.some(
		({ directory, members }) => directory === "" && members.length > 0,
	);
	const languageOf = new Map(
		languages.flatMap(([name, language]) =>
			nearby
				.filter((file) => name === getLastPart(file))
				.map((file) => [getFolder(file), language] as const),
		),
	);
	const manifests = [...languageOf]
		.map(([directory, language]) => ({ directory, language }))
		.toSorted((a, b) => a.directory.length - b.directory.length)
		.slice(0, MAX_APPS);
	const inOtherLanguages = manifests
		.filter(
			({ directory, language }) =>
				directory !== "" ||
				!isWorkspace ||
				!manifests.some(
					(other) => other.directory !== "" && other.language === language,
				),
		)
		.map(({ directory }) => directory)
		.filter(
			(directory, _, all) =>
				directory === "" ||
				!all.some((other) => other === "" || directory.startsWith(`${other}/`)),
		);

	const found = new Set([...inJavaScript, ...inOtherLanguages]);
	if (found.has("")) {
		const others = [...found].filter((directory) => directory !== "");
		return ["", ...others].slice(0, MAX_APPS);
	}
	const inDockerfiles = nearby
		.filter((file) => getLastPart(file) === "Dockerfile" && !holdsNoApp(file))
		.map(getFolder);
	const all = new Set([...found, ...inDockerfiles]);
	return all.size === 0 ? [""] : [...all].slice(0, MAX_APPS);
};

export const findApps = (
	{ repo, folder, files, texts }: RepoFiles,
	chosen: ReadonlyArray<ChosenApp> = [],
): ReadonlyArray<App> => {
	const repoName = getLastPart(repo).toLowerCase();
	const packages = readPackages(texts);

	const findNextExport = (directory: string) => {
		const config = texts
			.find(({ path }) => path.startsWith(joinPath(directory, "next.config.")))
			?.text.slice(0, MAX_CONFIG_LENGTH)
			.replace(/\/\*[\s\S]*?\*\/|^[ \t]*\/\/.*$/gm, "");
		if (!config || !/output\s*:\s*["']export["']/.test(config)) return null;
		const [, folder = ".next"] =
			/distDir\s*:\s*["'](.+?)["']/.exec(config) ?? [];
		return folder === ".next" ? "out" : folder;
	};

	const planApp = (directory: string): App => {
		const app = packages.find((json) => json.directory === directory);
		const workspace = app?.workspace;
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
					? planMember(app, workspace, {
							manager,
							siblings: packages.filter(
								(other) => other.workspace === workspace,
							),
							isSite: framework?.kind === "site",
							exportFolder: findNextExport(directory),
						})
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

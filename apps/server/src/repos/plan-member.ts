import type { BuildPlan } from "./app";
import type { Package } from "./packages";

const runScript = {
	bun: (name: string, script: string) => `bun run --filter ${name} ${script}`,
	pnpm: (name: string, script: string) => `pnpm --filter ${name} run ${script}`,
	yarn: (name: string, script: string) =>
		`yarn workspace ${name} run ${script}`,
	npm: (name: string, script: string) =>
		`npm run ${script} --workspace=${name}`,
};
type PackageManager = keyof typeof runScript;

const lockfiles: ReadonlyArray<readonly [string, PackageManager]> = [
	["bun.lock", "bun"],
	["bun.lockb", "bun"],
	["pnpm-lock.yaml", "pnpm"],
	["yarn.lock", "yarn"],
	["package-lock.json", "npm"],
];

const isManager = (name: string): name is PackageManager =>
	Object.hasOwn(runScript, name);

export const findManager = (
	files: ReadonlyArray<string>,
	{ directory, json }: Package,
): PackageManager => {
	const prefix = directory === "" ? "" : `${directory}/`;
	const locked = lockfiles.find(([name]) => files.includes(prefix + name));
	if (locked !== undefined) return locked[1];
	const [declared = ""] = json.packageManager?.split("@") ?? [];
	return isManager(declared) ? declared : "npm";
};

const getServerCommand = (
	folder: string,
	installed: Record<string, string>,
	isBun: boolean,
) => {
	const runtime = isBun ? "bun" : "node";
	const runPackage = isBun ? "bunx" : "npx -y";
	if (installed.next) return `cd ${folder} && ${runPackage} next start`;
	const hasTanStack = installed["@tanstack/react-start"] !== undefined;
	if (installed.nuxt || (hasTanStack && installed.nitro)) {
		return `${runtime} ${folder}/.output/server/index.mjs`;
	}
	if (hasTanStack) {
		return `cd ${folder} && ${runPackage} srvx --prod -s ../client dist/server/server.js`;
	}
	if (
		installed["@sveltejs/adapter-auto"] ||
		installed["@sveltejs/adapter-node"]
	) {
		return `${runtime} ${folder}/build/index.js`;
	}
	if (installed["@astrojs/node"]) {
		return `HOST=0.0.0.0 ${runtime} ${folder}/dist/server/entry.mjs`;
	}
	return null;
};

const getStaticOutput = (
	installed: Record<string, string>,
	buildScript = "",
) => {
	if (installed["@sveltejs/adapter-static"]) return "build";
	if (/\bnux[it] generate/.test(buildScript)) return ".output/public";
	return null;
};

const findDependencies = (
	app: Package,
	siblings: ReadonlyArray<Package>,
	visited = new Set([app.directory]),
): ReadonlyArray<string> => {
	const installed = { ...app.json.devDependencies, ...app.json.dependencies };
	return siblings.flatMap((sibling) => {
		const { name, scripts } = sibling.json;
		if (name === undefined || installed[name] === undefined) return [];
		if (visited.has(sibling.directory)) return [];
		visited.add(sibling.directory);
		const before = findDependencies(sibling, siblings, visited);
		return scripts?.build === undefined ? before : [...before, name];
	});
};

export const planMember = (
	app: Package,
	workspace: Package,
	{
		manager,
		siblings,
		isSite,
		exportFolder,
	}: {
		readonly manager: PackageManager;
		readonly siblings: ReadonlyArray<Package>;
		readonly isSite: boolean;
		readonly exportFolder: string | null;
	},
): BuildPlan => {
	const { directory, json } = app;
	const { name, scripts = {} } = json;
	const installed = { ...json.devDependencies, ...json.dependencies };
	const folder = directory.slice(workspace.directory.length).replace(/^\//, "");
	const run = (script: string, filter = name) => {
		if (scripts[script] === undefined) return null;
		return filter === undefined
			? `cd ${folder} && ${manager} run ${script}`
			: runScript[manager](filter, script);
	};
	const findsDependencies = manager === "pnpm" && name !== undefined;
	const build = findsDependencies ? run("build", `${name}...`) : run("build");
	const dependencies = findsDependencies ? [] : findDependencies(app, siblings);
	const usesAdapterAuto = installed["@sveltejs/adapter-auto"] !== undefined;
	const plan = {
		directory: workspace.directory,
		buildCommand:
			build === null
				? null
				: [
						...dependencies.map((dependency) =>
							runScript[manager](dependency, "build"),
						),
						usesAdapterAuto ? `GCP_BUILDPACKS=1 ${build}` : build,
					].join(" && "),
		startCommand: null,
		outputDirectory: null,
	};
	if (exportFolder !== null) {
		return { ...plan, outputDirectory: `${folder}/${exportFolder}` };
	}

	const staticOutput = getStaticOutput(installed, scripts.build);
	const serverCommand =
		staticOutput === null
			? getServerCommand(folder, installed, manager === "bun")
			: null;
	const startCommand = run("start") ?? serverCommand;
	if (startCommand !== null || !isSite) return { ...plan, startCommand };
	return { ...plan, outputDirectory: `${folder}/${staticOutput ?? "dist"}` };
};

import { Glob, YAML } from "bun";
import { Option, Schema } from "effect";
import type { RepoFiles } from "./find-apps";

const Names = Schema.Record(Schema.String, Schema.String);
const Globs = Schema.Array(Schema.String);

const PackageJson = Schema.Struct({
	name: Schema.optional(Schema.String),
	packageManager: Schema.optional(Schema.String),
	scripts: Schema.optional(Names),
	dependencies: Schema.optional(Names),
	devDependencies: Schema.optional(Names),
	workspaces: Schema.optional(
		Schema.Union([Globs, Schema.Struct({ packages: Schema.optional(Globs) })]),
	),
});

const PnpmWorkspace = Schema.Struct({ packages: Globs });

export type Package = {
	readonly directory: string;
	readonly json: typeof PackageJson.Type;
	readonly members: ReadonlyArray<string>;
	readonly workspace?: Package | undefined;
};

const MAX_GLOBS = 100;

const isGlobs = Schema.is(Globs);

const decodePackage = Schema.decodeUnknownOption(
	Schema.fromJsonString(PackageJson),
);
const decodeWorkspace = Schema.decodeUnknownOption(PnpmWorkspace);

const readPnpmMembers = Option.liftThrowable((text: string) =>
	YAML.parse(text),
);

const decodePackages = (texts: RepoFiles["texts"]): ReadonlyArray<Package> =>
	texts.flatMap(({ path, text }) => {
		if (!/(^|\/)package\.json$/.test(path)) return [];
		const directory = path.replace(/\/?package\.json$/, "");
		const pnpm = texts.find(
			(file) =>
				file.path === path.replace(/package\.json$/, "pnpm-workspace.yaml"),
		);
		const pnpmMembers = Option.fromUndefinedOr(pnpm?.text).pipe(
			Option.flatMap(readPnpmMembers),
			Option.flatMap(decodeWorkspace),
			Option.map(({ packages }) => packages),
		);
		return Option.match(decodePackage(text), {
			onNone: () => [],
			onSome: (json) => {
				const { workspaces = [] } = json;
				const { packages: declared = [] } = isGlobs(workspaces)
					? { packages: workspaces }
					: workspaces;
				return [
					{
						directory,
						json,
						members: Option.getOrElse(pnpmMembers, () => declared).slice(
							0,
							MAX_GLOBS,
						),
					},
				];
			},
		});
	});

const isMember = (path: string, globs: ReadonlyArray<string>) => {
	const matches = (glob: string) =>
		new Glob(glob.replace(/^\.\//, "").replace(/\/$/, "")).match(path);
	return (
		globs.some((glob) => !glob.startsWith("!") && matches(glob)) &&
		!globs.some((glob) => glob.startsWith("!") && matches(glob.slice(1)))
	);
};

const findWorkspace = (
	{ directory }: Package,
	packages: ReadonlyArray<Package>,
) =>
	packages.find((root) => {
		const prefix = root.directory === "" ? "" : `${root.directory}/`;
		return (
			directory !== root.directory &&
			directory.startsWith(prefix) &&
			isMember(directory.slice(prefix.length), root.members)
		);
	});

export const readPackages = (
	texts: RepoFiles["texts"],
): ReadonlyArray<Package> => {
	const packages = decodePackages(texts);
	return packages.map((app) => ({
		...app,
		workspace: findWorkspace(app, packages),
	}));
};

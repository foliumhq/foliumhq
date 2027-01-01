import { getImagePath, parseImage } from "@foliumhq/api/parse-image";
import { parseRepo } from "@foliumhq/api/parse-repo";
import { DatabaseEngine } from "@foliumhq/api/project";
import type { Repo } from "@foliumhq/api/repo";
import type { IconNode } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Database, Plus, Terminal } from "lucide";
import { Docker, GitHub, Postgres, Redis } from "#components/brand-icons";

export const AddKind = Schema.Literals(["repo", "database", "image"]);
export type AddKind = typeof AddKind.Type;

export const AddPick = UiSchema.TaggedEnum({
	Kind: { kind: AddKind },
	Repo: { repo: Schema.String },
	Database: { engine: DatabaseEngine },
	Image: { image: Schema.String },
	ConnectRepos: { url: Schema.String },
	Cli: {},
});
export type AddPick = typeof AddPick.Type;

const EXPLICIT = /[:@]|\.[^/]*\//;

export type AddOption = {
	id: string;
	label: string;
	icon: IconNode;
	pick: AddPick;
};

const kinds: ReadonlyArray<AddOption> = [
	{
		id: "kind-repo",
		label: "Repo",
		icon: GitHub,
		pick: { _tag: "Kind", kind: "repo" },
	},
	{
		id: "kind-database",
		label: "Database",
		icon: Database,
		pick: { _tag: "Kind", kind: "database" },
	},
	{
		id: "kind-image",
		label: "Docker image",
		icon: Docker,
		pick: { _tag: "Kind", kind: "image" },
	},
];

const databases: ReadonlyArray<AddOption> = [
	{
		id: "database-postgres",
		label: "Postgres",
		icon: Postgres,
		pick: { _tag: "Database", engine: "postgres" },
	},
	{
		id: "database-redis",
		label: "Redis",
		icon: Redis,
		pick: { _tag: "Database", engine: "redis" },
	},
];

const cli: AddOption = {
	id: "cli",
	label: "Deploy with the CLI",
	icon: Terminal,
	pick: { _tag: "Cli" },
};

const getFoundRepos = (
	search: string,
	repos: ReadonlyArray<Repo>,
): ReadonlyArray<AddOption> =>
	repos
		.filter(({ fullName }) =>
			fullName.toLowerCase().includes(search.toLowerCase()),
		)
		.map(({ fullName }) => ({
			id: `repo-${fullName}`,
			label: fullName,
			icon: GitHub,
			pick: { _tag: "Repo", repo: fullName },
		}));

function getTypedRepo(search: string): ReadonlyArray<AddOption> {
	const typed = parseRepo(search);
	if (typed === undefined) return [];
	return [
		{
			id: "typed-repo",
			label: `Deploy ${typed.repo}`,
			icon: GitHub,
			pick: { _tag: "Repo", repo: search },
		},
	];
}

function getTypedImage(search: string): ReadonlyArray<AddOption> {
	const image = parseImage(search);
	if (image === undefined) return [];
	return [
		{
			id: "typed-image",
			label: `Run ${getImagePath(image)}`,
			icon: Docker,
			pick: { _tag: "Image", image },
		},
	];
}

export function getAddOptions(
	kind: AddKind | null,
	text: string,
	repos: ReadonlyArray<Repo>,
	connectUrl: string | null,
	isSearching: boolean,
): ReadonlyArray<AddOption> {
	const search = text.trim();
	if (kind === null && search === "") return kinds;

	const foundDatabases = databases.filter(({ label }) =>
		label.toLowerCase().startsWith(search.toLowerCase()),
	);
	const isSettled = !isSearching || kind === "repo" || EXPLICIT.test(search);
	const foundRepos = getFoundRepos(search, repos);
	const typedRepo =
		foundRepos.length === 0 && isSettled ? getTypedRepo(search) : [];
	const typedImage = getTypedImage(search);
	if (kind === null) {
		return [
			...foundDatabases,
			...foundRepos,
			...typedRepo,
			...(isSettled ? typedImage : []),
		];
	}

	const connect: ReadonlyArray<AddOption> =
		connectUrl === null
			? []
			: [
					{
						id: "connect-repos",
						label: "Add repos from GitHub",
						icon: Plus,
						pick: { _tag: "ConnectRepos", url: connectUrl },
					},
				];
	return {
		repo: [...foundRepos, ...typedRepo, ...connect, cli],
		database: foundDatabases,
		image: typedImage,
	}[kind];
}

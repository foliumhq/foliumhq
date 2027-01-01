import { getImagePath, parseImage } from "@foliumhq/api/parse-image";
import { parseRepo } from "@foliumhq/api/parse-repo";
import { DatabaseEngine } from "@foliumhq/api/project";
import type { Repo } from "@foliumhq/api/repo";
import type { IconNode } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Database } from "lucide";
import { Docker, GitHub, Postgres, Redis } from "#components/brand-icons";

export const AddKind = Schema.Literals(["repo", "database", "image"]);
export type AddKind = typeof AddKind.Type;

export const AddPick = UiSchema.TaggedEnum({
	Kind: { kind: AddKind },
	Repo: { repo: Schema.String },
	Database: { engine: DatabaseEngine },
	Image: { image: Schema.String },
});
export type AddPick = typeof AddPick.Type;

const EXPLICIT = /[/:@]/;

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

const toRepoOption = (label: string, repo: string): AddOption => ({
	id: `repo-${label}`,
	label,
	icon: GitHub,
	pick: { _tag: "Repo", repo },
});

function getRepoOptions(
	search: string,
	repos: ReadonlyArray<Repo>,
): ReadonlyArray<AddOption> {
	const typed = parseRepo(search);
	const exact = typed?.repo.toLowerCase();
	const found = repos
		.map(({ fullName }) => fullName)
		.filter((name) => name.toLowerCase().includes(search.toLowerCase()));
	const exactOptions = found
		.filter((name) => name.toLowerCase() === exact)
		.map((name) => toRepoOption(name, name));
	const typedOptions =
		typed === undefined || exactOptions.length > 0
			? []
			: [toRepoOption(`Deploy ${typed.repo}`, search)];
	const otherOptions = found
		.filter((name) => name.toLowerCase() !== exact)
		.map((name) => toRepoOption(name, name));
	return [...typedOptions, ...exactOptions, ...otherOptions];
}

function getImageOptions(search: string): ReadonlyArray<AddOption> {
	const image = parseImage(search);
	if (image === undefined) return [];
	return [
		{
			id: "image",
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
	isSearching: boolean,
): ReadonlyArray<AddOption> {
	const search = text.trim();
	const images = getImageOptions(search);
	const foundDatabases = databases.filter(({ label }) =>
		label.toLowerCase().startsWith(search.toLowerCase()),
	);
	if (kind === "repo") return getRepoOptions(search, repos);
	if (kind === "database") return foundDatabases;
	if (kind === "image") return images;
	if (search === "") return kinds;

	const ownRepos = repos.filter(({ isOwn }) => isOwn);
	const isSettled = !isSearching || EXPLICIT.test(search);
	return [
		...foundDatabases,
		...getRepoOptions(search, ownRepos),
		...(isSettled ? images : []),
	];
}

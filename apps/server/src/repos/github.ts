import { ReposUnavailable } from "@foliumhq/api/repo";
import {
	Cache,
	Context,
	Data,
	Effect,
	Layer,
	Option,
	Schema,
	Stream,
} from "effect";
import { ServerConfig } from "../config";
import {
	GitHubClient,
	noneIfMissing,
	noneIfRefused,
	type Token,
} from "../github/github-client";

export class RepoUnreadable extends Data.TaggedError("RepoUnreadable")<{
	readonly message: string;
}> {}

type Source = {
	readonly repo: string;
	readonly repoId: number | null;
	readonly userId: string | null;
	readonly branch: string;
};

const RepoRow = Schema.Struct({
	id: Schema.Int,
	full_name: Schema.String,
	language: Schema.NullOr(Schema.String),
	pushed_at: Schema.DateTimeUtcFromString,
	private: Schema.Boolean,
	default_branch: Schema.String,
	owner: Schema.Struct({ id: Schema.Int }),
});

type OpenRepo = {
	readonly row: typeof RepoRow.Type;
	readonly token: Token;
};

const Commit = Schema.Struct({
	sha: Schema.String,
	commit: Schema.Struct({ message: Schema.String }),
});

const Tree = Schema.Struct({
	tree: Schema.Array(
		Schema.Struct({
			path: Schema.String,
			type: Schema.String,
			size: Schema.optional(Schema.Int),
		}),
	),
});

const MAX_DESCRIBING_FILES = 100;
const MAX_DESCRIBING_BYTES = 200_000;

const describesApps = (path: string) =>
	!path.includes("node_modules") &&
	(/^readme\.md$/i.test(path) ||
		/(^|\/)(package\.json|pnpm-workspace\.yaml|next\.config\.(js|mjs|ts)|Cargo\.toml|build\.rs|go\.mod|pyproject\.toml|requirements\.txt|Gemfile|mix\.exs|composer\.json|pom\.xml|Procfile|Makefile)$/.test(
			path,
		));

const getFolder = (path: string) => path.split("/").slice(0, -1).join("/");

const isAbove = (path: string, folder: string) =>
	getFolder(path) === "" || `${folder}/`.startsWith(`${getFolder(path)}/`);

const getDepth = (path: string) => path.split("/").length;

const cannotOpen = (repo: string) =>
	new RepoUnreadable({
		message: `Couldn’t open ${repo}. If it’s private, add it from GitHub first`,
	});

const explainAs =
	(message: string) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>) =>
		Effect.catchIf(
			effect,
			(error) => !(error instanceof RepoUnreadable),
			(error) =>
				Effect.logWarning(message, error).pipe(
					Effect.andThen(new RepoUnreadable({ message })),
				),
		);

const make = Effect.gen(function* () {
	const client = yield* GitHubClient;
	const { gitHubToken: serverToken } = yield* ServerConfig;

	const listPage = (page: number, token: Token) =>
		client
			.get(
				`/user/repos?sort=pushed&per_page=100&page=${page}`,
				Schema.Array(RepoRow),
				token,
			)
			.pipe(
				Effect.map((repos) => {
					const hasMore = repos.length === 100 && page < 10;
					return [
						repos,
						hasMore ? Option.some(page + 1) : Option.none<number>(),
					] as const;
				}),
			);

	const ownRepos = yield* Cache.make({
		capacity: 1_000,
		timeToLive: "30 seconds",
		lookup: Effect.fnUntraced(function* (userId: string) {
			const token = yield* client.getUserToken(userId);
			if (Option.isNone(token)) return Option.none();
			const repos = yield* Stream.paginate(1, (page) =>
				listPage(page, token),
			).pipe(Stream.runCollect, noneIfRefused);
			return Option.map(repos, (repos) => ({ repos, token }));
		}),
	});

	const searchPublic = Effect.fnUntraced(function* (
		search: string,
		token: Token,
	) {
		const [owner = "", name = ""] = search.split("/");
		if (owner === "") return [];
		if (!search.includes("/")) {
			const { items } = yield* client.get(
				`/search/repositories?q=${encodeURIComponent(owner)}&per_page=10`,
				Schema.Struct({ items: Schema.Array(RepoRow) }),
				token,
			);
			return items;
		}
		const repos = yield* client
			.get(
				`/users/${encodeURIComponent(owner)}/repos?sort=pushed&per_page=100`,
				Schema.Array(RepoRow),
				token,
			)
			.pipe(noneIfMissing);
		return Option.getOrElse(repos, () => []).filter(({ full_name }) =>
			full_name.toLowerCase().startsWith(`${owner}/${name}`),
		);
	});

	const listRepos = Effect.fn("GitHub.listRepos")(
		function* (userId: string, input: string, limit: number) {
			const search = input.trim().toLowerCase();
			const { repos, token } = Option.getOrElse(
				yield* Cache.get(ownRepos, userId),
				() => ({ repos: [], token: serverToken }),
			);
			const own = repos.filter(({ full_name }) =>
				full_name.toLowerCase().includes(search),
			);
			const found = yield* searchPublic(search, token).pipe(
				Effect.catchIf(
					() => own.length > 0,
					() => Effect.succeed([]),
				),
			);
			const others = found.filter(
				(repo) => !repo.private && !own.some(({ id }) => id === repo.id),
			);
			return [...own, ...others].slice(0, limit);
		},
		Effect.mapError(
			() =>
				new ReposUnavailable({ message: "GitHub isn’t answering right now" }),
		),
	);

	const findHead = Effect.fnUntraced(function* (
		{ row, token }: OpenRepo,
		branch: string,
	) {
		const ref = encodeURIComponent(`heads/${branch}`);
		const found = yield* client
			.get(`/repositories/${row.id}/commits/${ref}`, Commit, token)
			.pipe(noneIfMissing);
		return Option.map(found, ({ sha, commit }) => {
			const [message = ""] = commit.message.split("\n");
			return { sha, message, branch };
		});
	});

	const findTree = Effect.fnUntraced(function* (repo: OpenRepo, tree: string) {
		const parts = tree.split("/");
		for (const index of parts.keys()) {
			const branch = parts.slice(0, index + 1).join("/");
			const commit = yield* findHead(repo, branch);
			const folder = parts.slice(index + 1).join("/");
			if (Option.isSome(commit)) return { commit: commit.value, folder };
		}
		return yield* new RepoUnreadable({
			message: `There’s no branch called ${tree} in ${repo.row.full_name}`,
		});
	});

	const openAs = Effect.fnUntraced(function* (
		userId: string | null,
		repo: string,
	) {
		const userToken =
			userId === null ? Option.none() : yield* client.getUserToken(userId);
		if (Option.isSome(userToken)) {
			const row = yield* client
				.get(`/repos/${repo}`, RepoRow, userToken)
				.pipe(noneIfRefused);
			if (Option.isSome(row)) return { row: row.value, token: userToken };
		}
		const row = yield* client
			.get(`/repos/${repo}`, RepoRow, serverToken)
			.pipe(noneIfMissing);
		if (Option.isSome(row) && !row.value.private) {
			return { row: row.value, token: serverToken };
		}
		return yield* cannotOpen(repo);
	});

	const readRepo = Effect.fn("GitHub.readRepo")(function* (
		userId: string | null,
		repo: string,
		tree: string | null,
	) {
		const open = yield* openAs(userId, repo).pipe(
			explainAs(`Couldn’t open ${repo}`),
		);
		const { row, token } = open;
		return yield* Effect.gen(function* () {
			const { commit, folder } = yield* findTree(
				open,
				tree ?? row.default_branch,
			);
			const { tree: entries } = yield* client.get(
				`/repositories/${row.id}/git/trees/${commit.sha}?recursive=1`,
				Tree,
				token,
			);
			const files = entries
				.filter(({ type }) => type === "blob")
				.map(({ path }) => path);
			const isDockerfile = folder === "" && files.includes("Dockerfile");
			const describing = entries
				.filter(
					({ type, size = 0 }) =>
						type === "blob" && size <= MAX_DESCRIBING_BYTES,
				)
				.map(({ path }) => path)
				.filter((path) => !isDockerfile && describesApps(path))
				.toSorted((a, b) => getDepth(a) - getDepth(b));
			const read = [
				...describing.filter((path) => isAbove(path, folder)),
				...describing.filter(
					(path) => !isAbove(path, folder) && getDepth(path) <= 4,
				),
			].slice(0, MAX_DESCRIBING_FILES);
			const texts = yield* Effect.forEach(
				read,
				(path) =>
					client
						.getText(
							`https://raw.githubusercontent.com/${row.full_name}/${commit.sha}/${path}`,
							row.private ? token : Option.none(),
						)
						.pipe(
							noneIfMissing,
							Effect.retry({ times: 2 }),
							Effect.map((text) =>
								Option.toArray(text).map((text) => ({ path, text })),
							),
						),
				{ concurrency: 8 },
			);
			return {
				repo: row.full_name,
				repoId: row.id,
				branch: commit.branch,
				commit,
				folder: folder || null,
				files,
				texts: texts.flat(),
			};
		}).pipe(explainAs(`Couldn’t read ${row.full_name}`));
	});

	const openSource = Effect.fnUntraced(function* ({
		repo,
		repoId,
		userId,
	}: Omit<Source, "branch">) {
		const id =
			repoId ?? (yield* client.get(`/repos/${repo}`, RepoRow, serverToken)).id;
		const repoToken = yield* client.getRepoToken(id);
		const token = Option.orElse(repoToken, () => serverToken);
		const found = yield* client
			.get(`/repositories/${id}`, RepoRow, token)
			.pipe(noneIfMissing);
		if (Option.isNone(found)) return yield* cannotOpen(repo);
		const { value: row } = found;
		const deploysOnPush = Option.isSome(repoToken);
		if (!row.private) return { row, token, deploysOnPush };
		if (!deploysOnPush) return yield* cannotOpen(repo);
		if (!(yield* client.canRead(userId, id, repoToken))) {
			return yield* new RepoUnreadable({
				message: `Your GitHub account can’t read ${row.full_name}`,
			});
		}
		return { row, token, deploysOnPush };
	});

	const readHead = Effect.fn("GitHub.readHead")(function* ({
		branch,
		...source
	}: Source) {
		return yield* Effect.gen(function* () {
			const open = yield* openSource(source);
			const { row, token, deploysOnPush } = open;
			const commit = yield* findHead(open, branch);
			if (Option.isNone(commit)) {
				return yield* new RepoUnreadable({
					message: `There’s no branch called ${branch} in ${row.full_name}`,
				});
			}
			return {
				repo: row.full_name,
				repoId: row.id,
				commit: commit.value,
				deploysOnPush,
				cloneToken: row.private ? token : Option.none(),
			};
		}).pipe(explainAs(`Couldn’t read ${branch} in ${source.repo}`));
	});

	const getAddPage = Effect.fn("GitHub.getAddPage")(function* (
		userId: string,
		repo: string | null,
	) {
		const page = yield* client.getInstallPage;
		if (repo === null) return page;
		const open = yield* Effect.option(openAs(userId, repo));
		return Option.match(open, {
			onNone: () => page,
			onSome: ({ row }) =>
				`${page}/permissions?suggested_target_id=${row.owner.id}&repository_ids[]=${row.id}`,
		});
	});

	return {
		listRepos,
		readRepo,
		readHead,
		getAddPage,
		forgetRepos: (userId: string) => Cache.invalidate(ownRepos, userId),
	};
});

export class GitHub extends Context.Service<
	GitHub,
	Effect.Success<typeof make>
>()("server/repos/GitHub") {
	static readonly layer = Layer.effect(GitHub, make);
}

import { ReposUnavailable } from "@foliumhq/api/repo";
import { Context, Data, Effect, Layer, Option, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ServerConfig } from "../config";
import { findApps, PackageJson } from "./find-apps";

export class RepoUnreadable extends Data.TaggedError("RepoUnreadable")<{
	readonly message: string;
}> {}

const RepoRow = Schema.Struct({
	full_name: Schema.String,
	language: Schema.NullOr(Schema.String),
	pushed_at: Schema.DateTimeUtcFromString,
	private: Schema.Boolean,
	default_branch: Schema.String,
});

const Commit = Schema.Struct({
	sha: Schema.String,
	commit: Schema.Struct({ message: Schema.String }),
});

const Tree = Schema.Struct({
	tree: Schema.Array(
		Schema.Struct({ path: Schema.String, type: Schema.String }),
	),
});

const MAX_PACKAGES = 50;

const isPackageJson = (path: string) =>
	/^([^/]+\/){0,3}package\.json$/.test(path) && !path.includes("node_modules");

const make = Effect.gen(function* () {
	const http = yield* HttpClient.HttpClient;
	const { gitHubToken } = yield* ServerConfig;

	const get = <A>(url: URL, schema: Schema.Codec<A, unknown>) => {
		const request = HttpClientRequest.get(url).pipe(
			HttpClientRequest.setHeader("user-agent", "folium"),
			Option.match(gitHubToken, {
				onNone: () => (request) => request,
				onSome: (token) => HttpClientRequest.bearerToken(token),
			}),
		);
		return http
			.execute(request)
			.pipe(
				Effect.flatMap(HttpClientResponse.filterStatusOk),
				Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
				Effect.scoped,
				Effect.timeout("15 seconds"),
			);
	};
	const api = (path: string) => new URL(path, "https://api.github.com");

	const listRepos = Effect.fn("GitHub.listRepos")(
		function* (search: string) {
			const [owner = "", name = ""] = search.trim().split("/");
			if (owner === "") return [];
			if (!search.includes("/")) {
				const url = api("/search/repositories");
				url.searchParams.set("q", owner);
				url.searchParams.set("per_page", "10");
				const Found = Schema.Struct({ items: Schema.Array(RepoRow) });
				return (yield* get(url, Found)).items;
			}
			const url = api(`/users/${encodeURIComponent(owner)}/repos`);
			url.searchParams.set("sort", "pushed");
			url.searchParams.set("per_page", "100");
			const repos = yield* get(url, Schema.Array(RepoRow));
			const prefix = `${owner}/${name}`.toLowerCase();
			return repos
				.filter(({ full_name }) => full_name.toLowerCase().startsWith(prefix))
				.slice(0, 10);
		},
		Effect.catchTag("HttpClientError", (error) =>
			error.response?.status === 404 ? Effect.succeed([]) : Effect.fail(error),
		),
		Effect.mapError(
			() =>
				new ReposUnavailable({ message: "GitHub isn’t answering right now" }),
		),
	);

	const getHead = Effect.fnUntraced(function* (repo: string, branch: string) {
		const { sha, commit } = yield* get(
			api(`/repos/${repo}/commits/${encodeURIComponent(branch)}`),
			Commit,
		);
		const [message = ""] = commit.message.split("\n");
		return { sha, message, branch };
	});

	const readHead = (repo: string, branch: string) =>
		getHead(repo, branch).pipe(
			Effect.mapError(
				() =>
					new RepoUnreadable({ message: `Couldn’t read ${branch} in ${repo}` }),
			),
		);

	const readRepo = Effect.fn("GitHub.readRepo")(function* (
		repo: string,
		folder: string | null,
	) {
		const { full_name, default_branch: branch } = yield* get(
			api(`/repos/${repo}`),
			RepoRow,
		).pipe(
			Effect.mapError(
				() =>
					new RepoUnreadable({
						message: `Couldn’t open ${repo}. Is it public?`,
					}),
			),
		);

		return yield* Effect.gen(function* () {
			const commit = yield* getHead(full_name, branch);
			const { tree } = yield* get(
				api(`/repos/${full_name}/git/trees/${commit.sha}?recursive=1`),
				Tree,
			);
			const files = tree
				.filter(({ type }) => type === "blob")
				.map(({ path }) => path);
			const manifests =
				folder === null
					? files.filter(isPackageJson).slice(0, MAX_PACKAGES)
					: files.filter((path) => path === `${folder}/package.json`);
			const packages = yield* Effect.forEach(
				manifests,
				Effect.fnUntraced(function* (path) {
					const raw = new URL(
						`/${full_name}/${commit.sha}/${path}`,
						"https://raw.githubusercontent.com",
					);
					const response = yield* http.get(raw);
					const text = yield* response.text;
					const json = yield* Schema.decodeEffect(PackageJson)(text);
					return { directory: path.replace(/\/?package\.json$/, ""), json };
				}),
				{ concurrency: 8 },
			);
			return {
				repo: full_name,
				branch,
				commit,
				apps: findApps(full_name, files, packages, folder),
			};
		}).pipe(
			Effect.mapError(
				() => new RepoUnreadable({ message: `Couldn’t read ${full_name}` }),
			),
		);
	});

	return { listRepos, readHead, readRepo };
});

export class GitHub extends Context.Service<
	GitHub,
	Effect.Success<typeof make>
>()("server/repos/GitHub") {
	static readonly layer = Layer.effect(GitHub, make);
}

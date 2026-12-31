import { Live, Reader } from "@foliumhq/live/live";
import { and, desc, eq } from "drizzle-orm";
import {
	Cache,
	Context,
	Effect,
	Exit,
	Layer,
	Option,
	Redacted,
	Schema,
} from "effect";
import {
	HttpClient,
	HttpClientError,
	HttpClientRequest,
	HttpClientResponse,
} from "effect/http";
import { BetterAuth } from "../auth/better-auth";
import { accounts } from "../db/auth-tables";
import { GitHubApp } from "./github-app";

export type Token = Option.Option<Redacted.Redacted>;

const Installation = Schema.Struct({ id: Schema.Int });

const Check = Schema.Struct({ id: Schema.Int });

const RepoToken = Schema.Struct({
	token: Schema.RedactedFromValue(Schema.String),
});

const isRateLimited = ({ response }: HttpClientError.HttpClientError) =>
	response?.headers["retry-after"] !== undefined ||
	response?.headers["x-ratelimit-remaining"] === "0";

const catchStatus =
	(statuses: ReadonlyArray<number>) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>) =>
		effect.pipe(
			Effect.asSome,
			Effect.catchIf(
				(error) =>
					HttpClientError.isHttpClientError(error) &&
					!(error.response?.status === 403 && isRateLimited(error)) &&
					statuses.includes(error.response?.status ?? 0),
				() => Effect.succeedNone,
			),
		);
export const noneIfMissing = catchStatus([404, 422]);
export const noneIfRefused = catchStatus([401, 403, 404, 422]);

const findAccount = Effect.fn("findGitHubAccount")(function* (userId: string) {
	const db = yield* Reader;
	const [account] = yield* db
		.select({ id: accounts.id, gitHubId: accounts.accountId })
		.from(accounts)
		.where(and(eq(accounts.userId, userId), eq(accounts.providerId, "github")))
		.orderBy(desc(accounts.updatedAt))
		.limit(1);
	return account;
});

const make = Effect.gen(function* () {
	const http = yield* HttpClient.HttpClient;
	const live = yield* Live;
	const gitHubApp = yield* GitHubApp;
	const betterAuth = yield* BetterAuth;

	const execute = (
		request: HttpClientRequest.HttpClientRequest,
		token: Token,
	) =>
		request.pipe(
			HttpClientRequest.setHeader("user-agent", "folium"),
			Option.match(token, {
				onNone: () => (request) => request,
				onSome: (token) => HttpClientRequest.bearerToken(token),
			}),
			http.execute,
			Effect.flatMap(HttpClientResponse.filterStatusOk),
		);
	const send = <A>(
		request: HttpClientRequest.HttpClientRequest,
		schema: Schema.Codec<A, unknown>,
		token: Token,
	) =>
		execute(request, token).pipe(
			Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
			Effect.scoped,
			Effect.timeout("15 seconds"),
		);
	const get = <A>(
		path: string,
		schema: Schema.Codec<A, unknown>,
		token: Token,
	) =>
		send(
			HttpClientRequest.get(new URL(path, "https://api.github.com")),
			schema,
			token,
		);
	const download = (path: string, token: Token) =>
		HttpClientResponse.stream(
			execute(
				HttpClientRequest.get(new URL(path, "https://api.github.com")),
				token,
			),
		);

	const userTokens = yield* Cache.make({
		capacity: 1_000,
		timeToLive: "200 millis",
		lookup: (userId: string) =>
			Effect.gen(function* () {
				const account = yield* live.read(findAccount(userId));
				if (account === undefined || Option.isNone(yield* gitHubApp.keys)) {
					return Option.none();
				}
				const auth = yield* betterAuth.current;
				const { accessToken } = yield* Effect.tryPromise(() =>
					auth.api.getAccessToken({ body: { accountId: account.id, userId } }),
				);
				return accessToken.startsWith("ghu_")
					? Option.some(Redacted.make(accessToken))
					: Option.none();
			}).pipe(Effect.catch(() => Effect.succeedNone)),
	});

	const getUserToken = (userId: string) => Cache.get(userTokens, userId);

	const makeToken = Effect.fn("GitHubClient.makeToken")(function* (
		repoId: number,
		permissions: Record<string, "read" | "write">,
	) {
		if (Option.isNone(yield* gitHubApp.keys)) return Option.none();
		const jwt = Option.some(yield* gitHubApp.makeJwt);
		const installation = yield* get(
			`/repositories/${repoId}/installation`,
			Installation,
			jwt,
		).pipe(noneIfMissing);
		if (Option.isNone(installation)) return Option.none();
		const create = send(
			HttpClientRequest.post(
				`https://api.github.com/app/installations/${installation.value.id}/access_tokens`,
			).pipe(
				HttpClientRequest.bodyJsonUnsafe({
					repository_ids: [repoId],
					permissions,
				}),
			),
			RepoToken,
			jwt,
		);
		const revoke = ({ token }: typeof RepoToken.Type) =>
			HttpClientRequest.delete(
				"https://api.github.com/installation/token",
			).pipe(
				HttpClientRequest.setHeader("user-agent", "folium"),
				HttpClientRequest.bearerToken(token),
				http.execute,
				Effect.scoped,
				Effect.timeout("15 seconds"),
				Effect.ignore,
			);
		return yield* Effect.acquireRelease(create, (created, exit) =>
			Exit.hasInterrupts(exit) ? Effect.void : revoke(created),
		).pipe(
			Effect.map(({ token }) => token),
			noneIfRefused,
		);
	});

	const getRepoToken = (repoId: number) =>
		makeToken(repoId, { contents: "read", metadata: "read" });

	const getCheckToken = (repoId: number) =>
		makeToken(repoId, { checks: "write", metadata: "read" });

	const findPermission = Effect.fn("GitHubClient.findPermission")(function* (
		userId: string | null,
		repoId: number,
		repoToken: Token,
	) {
		if (userId === null) return "none";
		const account = yield* live.read(findAccount(userId));
		if (account === undefined) return "none";
		const { login } = yield* get(
			`/user/${account.gitHubId}`,
			Schema.Struct({ login: Schema.String }),
			repoToken,
		);
		const { permission } = yield* get(
			`/repositories/${repoId}/collaborators/${login}/permission`,
			Schema.Struct({ permission: Schema.String }),
			repoToken,
		);
		return permission;
	});

	const canRead = (userId: string | null, repoId: number, repoToken: Token) =>
		Effect.map(
			findPermission(userId, repoId, repoToken),
			(permission) => permission !== "none",
		);

	const canWrite = (userId: string | null, repoId: number, repoToken: Token) =>
		Effect.map(
			findPermission(userId, repoId, repoToken),
			(permission) => permission === "admin" || permission === "write",
		);

	const saveCheck = Effect.fn("GitHubClient.saveCheck")(function* (
		repoId: number,
		checkId: number | null,
		check: object,
		token: Token,
	) {
		const url = `https://api.github.com/repositories/${repoId}/check-runs`;
		const request =
			checkId === null
				? HttpClientRequest.post(url)
				: HttpClientRequest.patch(`${url}/${checkId}`);
		const { id } = yield* send(
			HttpClientRequest.bodyJsonUnsafe(request, check),
			Check,
			token,
		);
		return id;
	});

	const isConnected = Effect.fn("GitHubClient.isConnected")(function* (
		userId: string,
	) {
		const token = yield* getUserToken(userId);
		if (Option.isNone(token)) return false;
		const installations = yield* get(
			"/user/installations?per_page=1",
			Schema.Struct({ total_count: Schema.Int }),
			token,
		).pipe(noneIfRefused);
		return Option.isSome(installations);
	});

	const getInstallPage = Effect.gen(function* () {
		const { html_url: page } = yield* get(
			"/app",
			Schema.Struct({ html_url: Schema.String }),
			Option.some(yield* gitHubApp.makeJwt),
		);
		return `${page}/installations/new`;
	});

	return {
		get,
		download,
		getUserToken,
		getRepoToken,
		getCheckToken,
		canRead,
		canWrite,
		saveCheck,
		isConnected,
		getInstallPage,
	};
});

export class GitHubClient extends Context.Service<
	GitHubClient,
	Effect.Success<typeof make>
>()("server/github/GitHubClient") {
	static readonly layer = Layer.effect(GitHubClient, make);
}

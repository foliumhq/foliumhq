import { expect, test } from "bun:test";
import {
	ConfigProvider,
	Effect,
	Layer,
	Redacted,
	Schema,
	Stream,
} from "effect";
import { GitHubClient } from "../github/github-client";
import { GitHub } from "./github";

const Config = ConfigProvider.layer(
	ConfigProvider.fromUnknown({
		DATABASE_URL: "postgres://unused",
		PUBLIC_URL: "http://localhost:3002",
		AUTH_SECRET: "test",
		GITHUB_TOKEN: "server",
	}),
);

const privateRepo = {
	id: 7,
	full_name: "ana/secret",
	language: null,
	pushed_at: "2026-12-29T07:16:08Z",
	private: true,
	default_branch: "main",
	owner: { id: 1 },
};

const Client = Layer.succeed(GitHubClient, {
	get: (path, schema) =>
		Schema.decodeEffect(schema)(
			path.includes("/commits/")
				? { sha: "abc", commit: { message: "Secret plans" } }
				: privateRepo,
		),
	download: () => Stream.empty,
	getUserToken: () => Effect.succeedNone,
	getRepoToken: () => Effect.succeedSome(Redacted.make("app")),
	getCheckToken: () => Effect.succeedNone,
	canRead: (userId) => Effect.succeed(userId === "ana"),
	canWrite: () => Effect.succeed(false),
	saveCheck: () => Effect.succeed(1),
	isConnected: () => Effect.succeed(false),
	getInstallPage: Effect.succeed(""),
});

test("Folium reading a private repo doesn't let everyone deploy it", () =>
	Effect.gen(function* () {
		const gitHub = yield* GitHub;
		const imported = yield* Effect.flip(
			gitHub.readRepo("bob", "ana/secret", null),
		);
		expect(imported.message).toStartWith("Couldn’t open ana/secret");

		const source = { repo: "ana/secret", repoId: 7, branch: "main" };
		const pushed = yield* Effect.flip(
			gitHub.readHead({ ...source, userId: "bob" }),
		);
		expect(pushed.message).toBe("Your GitHub account can’t read ana/secret");
		const { commit } = yield* gitHub.readHead({ ...source, userId: "ana" });
		expect(commit.sha).toBe("abc");
	}).pipe(
		Effect.provide(GitHub.layer.pipe(Layer.provide([Client, Config]))),
		Effect.scoped,
		Effect.runPromise,
	));

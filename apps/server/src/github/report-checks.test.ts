import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { eq } from "drizzle-orm";
import { ConfigProvider, Effect, Layer, Redacted, Stream } from "effect";
import { createWorkspace } from "../auth/create-workspace";
import { buildImage } from "../builds/build-image";
import { users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { startDeployment } from "../deployments/start-deployment";
import { GitHubClient } from "./github-client";
import { reportChecks } from "./report-checks";
import { rerunSuite } from "./rerun-check";

const postgres = makeTestPostgres();

beforeAll(() => Effect.runPromise(postgres.start), 120_000);

afterAll(() => Effect.runPromise(postgres.stop));

const Config = Layer.unwrap(
	Effect.sync(() =>
		ConfigProvider.layer(
			ConfigProvider.fromUnknown({
				DATABASE_URL: postgres.getUrl(),
				PUBLIC_URL: "http://localhost:3002",
				AUTH_SECRET: "test",
			}),
		),
	),
);

const onGitHub = new Map<number, object>();

const Client = Layer.succeed(GitHubClient, {
	get: () => Effect.die("unused"),
	download: () => Stream.empty,
	getUserToken: () => Effect.succeedNone,
	getRepoToken: () => Effect.succeedNone,
	getCheckToken: () => Effect.succeedSome(Redacted.make("app")),
	canRead: () => Effect.succeed(true),
	canWrite: (userId) => Effect.succeed(userId === "ana"),
	saveCheck: (_repoId, checkId, check) =>
		Effect.sync(() => {
			const id = checkId ?? onGitHub.size + 1;
			onGitHub.set(id, { ...onGitHub.get(id), ...check });
			return id;
		}),
	isConnected: () => Effect.succeed(false),
	getInstallPage: Effect.succeed(""),
});

const Server = buildImage
	.toLayer({ run: () => Effect.never, onFailure: () => Effect.void })
	.pipe(
		Layer.provideMerge(Client),
		Layer.provideMerge(Database),
		Layer.provideMerge(Config),
	);

const commit = { sha: "abc", message: "Fix the cart", branch: "main" };

const saveServices = Effect.gen(function* () {
	const db = yield* Writer;
	for (const id of ["ana", "stranger"]) {
		const email = `${id}@folium.test`;
		yield* db
			.insert(users)
			.values({ id, name: id, email, emailVerified: true });
		const { id: projectId } = yield* createWorkspace(id).pipe(
			Effect.andThen(db.select().from(projects)),
			Effect.map((found) => found.at(-1) ?? { id: "" }),
		);
		yield* db.insert(services).values({
			id: `${id}-shop`,
			projectId,
			userId: id,
			name: `${id}-shop`,
			kind: "api",
			source: {
				_tag: "Repo",
				repo: "ana/shop",
				branch: "main",
				directory: "",
				summary: "",
			},
			plan: { buildCommand: null, startCommand: null, outputDirectory: null },
			repoId: 7,
			deploysOnPush: true,
			column: 0,
			row: 0,
		});
		yield* startDeployment(`${id}-shop`, commit);
	}
});

const fail = (error: string) =>
	Effect.flatMap(Writer, (db) =>
		db
			.update(deployments)
			.set({
				status: "failed",
				error,
				commit: { ...commit, sha: "newer" },
				build: { ...pending, status: "done" },
				deploy: { ...pending, status: "failed" },
			})
			.where(eq(deployments.status, "running")),
	);

test(
	"a failed deploy shows on the owner's commit without its error, and can run again",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveServices);
			yield* reportChecks();
			expect([...onGitHub.values()]).toMatchObject([
				{
					name: "Folium / ana-shop",
					head_sha: "abc",
					status: "in_progress",
					output: { title: "Building" },
				},
			]);

			yield* live.mutation(fail("Docker: no route to db.internal, hunter2"));
			yield* reportChecks();
			expect([...onGitHub.values()]).toMatchObject([
				{ conclusion: "failure", output: { title: "Failed to deploy" } },
			]);
			expect(JSON.stringify([...onGitHub.values()])).not.toMatch(
				/hunter2|db\.internal/,
			);

			const rerun = rerunSuite({
				action: "rerequested",
				check_suite: { head_sha: "abc" },
				repository: { id: 7 },
			});
			yield* live.mutation(rerun);
			yield* live.mutation(rerun);
			yield* reportChecks();
			expect([...onGitHub.values()]).toMatchObject([
				{ conclusion: "failure" },
				{ head_sha: "newer", status: "in_progress" },
			]);
			const count = live.read(
				Effect.flatMap(Reader, (db) => db.$count(deployments)),
			);
			expect(yield* count).toBe(3);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

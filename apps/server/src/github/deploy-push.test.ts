import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { asc } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { createWorkspace } from "../auth/create-workspace";
import { buildImage } from "../builds/build-image";
import { users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { deployPush } from "./deploy-push";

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

const Server = buildImage
	.toLayer({ run: () => Effect.never, onFailure: () => Effect.void })
	.pipe(Layer.provideMerge(Database), Layer.provideMerge(Config));

const REPO_ID = 7;

const saveApps = Effect.gen(function* () {
	const db = yield* Writer;
	for (const id of ["ana", "bob"]) {
		const email = `${id}@folium.test`;
		yield* db
			.insert(users)
			.values({ id, name: id, email, emailVerified: true });
	}
	yield* createWorkspace("ana");
	const [project] = yield* db.select().from(projects);
	const apps = [
		{ id: "api", branch: "main", directory: "apps/api" },
		{ id: "site", branch: "main", directory: "apps/site" },
		{ id: "next", branch: "next", directory: "apps/site" },
	];
	yield* db.insert(services).values(
		apps.map(({ id, branch, directory }) => ({
			id,
			projectId: project?.id ?? "",
			name: id,
			kind: "api" as const,
			source: {
				_tag: "Repo" as const,
				repo: "ana/shop",
				branch,
				directory,
				summary: "",
			},
			plan: { buildCommand: null, startCommand: null, outputDirectory: null },
			repoId: REPO_ID,
			column: 0,
			row: 0,
		})),
	);
});

const push = (deliveryId: string, file: string | null, changes = {}) =>
	deployPush(deliveryId, {
		ref: "refs/heads/main",
		after: "abc",
		head_commit: { message: "Fix the cart" },
		created: false,
		deleted: false,
		forced: false,
		repository: { id: REPO_ID },
		commits:
			file === null ? [] : [{ added: [], modified: [file], removed: [] }],
		...changes,
	});

test(
	"a push deploys only the apps it changes, once",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveApps);
			const readDeployed = live.read(
				Effect.gen(function* () {
					const db = yield* Reader;
					const rows = yield* db
						.select({ id: deployments.serviceId })
						.from(deployments)
						.orderBy(asc(deployments.serviceId));
					return rows.map(({ id }) => id);
				}),
			);
			const deployedBy = Effect.fnUntraced(function* (
				...args: Parameters<typeof push>
			) {
				yield* live.mutation(
					Effect.flatMap(Writer, (db) => db.delete(deployments)),
				);
				yield* live.mutation(push(...args));
				return yield* readDeployed;
			});

			expect(yield* deployedBy("1", "apps/api/main.ts")).toEqual(["api"]);
			expect(yield* deployedBy("1", "apps/api/main.ts")).toEqual([]);
			expect(yield* deployedBy("2", "packages/ui/a.ts")).toEqual([
				"api",
				"site",
			]);
			const forced = { forced: true };
			expect(yield* deployedBy("3", "apps/api/a.ts", forced)).toEqual([
				"api",
				"site",
			]);
			expect(yield* deployedBy("4", null, { ref: "refs/heads/next" })).toEqual([
				"next",
			]);
			expect(yield* deployedBy("5", null, { deleted: true })).toEqual([]);
			const other = { repository: { id: REPO_ID + 1 } };
			expect(yield* deployedBy("6", null, other)).toEqual([]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

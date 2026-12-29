import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { asc, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { buildImage } from "./build-image";
import { rebuildImage } from "./rebuild-image";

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
	.pipe(Layer.provideMerge(Database), Layer.provide(Config));

const id = "shop";
const commit = { sha: "abc", message: "Open the shop", branch: "main" };

const saveLiveApp = Effect.gen(function* () {
	const db = yield* Writer;
	yield* db.insert(organizations).values({
		id,
		name: id,
		slug: id,
		createdAt: sql`now()`,
	});
	yield* db.insert(projects).values({ id, organizationId: id, name: id });
	yield* db.insert(services).values({
		id,
		projectId: id,
		name: id,
		kind: "api",
		source: {
			_tag: "Repo",
			repo: "acme/shop",
			branch: "main",
			directory: "",
			summary: "",
		},
		plan: { buildCommand: null, startCommand: null, outputDirectory: null },
		column: 0,
		row: 0,
	});
	yield* db.insert(deployments).values({
		id,
		serviceId: id,
		status: "live",
		commit,
		build: pending,
		deploy: pending,
		start: pending,
	});
});

test(
	"a live app stays up while its lost image is built once more",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveLiveApp);
			yield* live.mutation(rebuildImage(id));
			yield* live.mutation(rebuildImage(id));
			const saved = yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					return yield* db
						.select({ status: deployments.status, commit: deployments.commit })
						.from(deployments)
						.orderBy(asc(deployments.createdAt));
				}),
			);
			expect(saved).toEqual([
				{ status: "live", commit },
				{ status: "running", commit },
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

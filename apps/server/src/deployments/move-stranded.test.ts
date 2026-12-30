import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { buildImage } from "../builds/build-image";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, serverHeartbeats, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { toReference } from "../projects/resolve-variables";
import { moveLive, moveStranded } from "./move-stranded";
import { beginPhase, pending } from "./phase";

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

const saveDeployment = Effect.fn(function* (
	id: string,
	spare: "online" | "offline",
	values: Partial<typeof deployments.$inferInsert>,
) {
	const db = yield* Writer;
	yield* db.insert(organizations).values({
		id,
		name: id,
		slug: id,
		createdAt: sql`now()`,
	});
	yield* db.insert(projects).values({ id, organizationId: id, name: id });
	yield* db.insert(servers).values([
		{
			id: `${id}-gone`,
			organizationId: id,
			name: "gone",
			status: "offline",
			credentialHash: `${id}-gone`,
		},
		{
			id: `${id}-spare`,
			organizationId: id,
			name: "spare",
			status: spare,
			credentialHash: `${id}-spare`,
		},
	]);
	yield* db.insert(serverHeartbeats).values({
		serverId: `${id}-gone`,
		seenAt: sql`now() - interval '6 minutes'`,
	});
	yield* db.insert(services).values({
		id,
		projectId: id,
		name: id,
		kind: "api",
		source: { _tag: "Image", image: "nginx" },
		serverIds: [`${id}-gone`],
		column: 0,
		row: 0,
	});
	yield* db.insert(deployments).values({
		id,
		serviceId: id,
		serverId: `${id}-gone`,
		image: "nginx",
		build: pending,
		deploy: yield* beginPhase("gone"),
		start: pending,
		createdAt: sql`now() - interval '1 hour'`,
		...values,
	});
});

const sweep = Effect.gen(function* () {
	const db = yield* Writer;
	yield* moveStranded();
	const [deployment] = yield* db
		.select()
		.from(deployments)
		.where(eq(deployments.id, "shop"));
	return [deployment?.serverId, deployment?.deploy.status];
});

test(
	"a deployment leaves a server that went away, or waits for one",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveDeployment("shop", "offline", {}));
			expect(yield* live.mutation(sweep)).toEqual([null, "waiting"]);

			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db.update(deployments).set({ serverId: "shop-gone" });
					yield* db
						.update(servers)
						.set({ status: "online" })
						.where(eq(servers.id, "shop-spare"));
				}),
			);
			expect(yield* live.mutation(sweep)).toEqual(["shop-spare", "running"]);
		}).pipe(
			Effect.provide(Database.pipe(Layer.provide(Config))),
			Effect.scoped,
			Effect.runPromise,
		),
	30_000,
);

test(
	"a live app moves off a server that went away, once, unless it has data or another service uses it",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const sweepLive = Effect.gen(function* () {
				const db = yield* Writer;
				yield* moveLive();
				const found = yield* db
					.select()
					.from(deployments)
					.where(inArray(deployments.serviceId, ["blog", "data", "api"]))
					.orderBy(asc(deployments.createdAt));
				return found.map((deployment) => [
					deployment.serviceId,
					deployment.status,
					deployment.serverId,
				]);
			});
			yield* live.mutation(
				saveDeployment("blog", "online", { status: "live" }),
			);
			yield* live.mutation(
				saveDeployment("data", "online", { status: "live" }),
			);
			yield* live.mutation(saveDeployment("api", "online", { status: "live" }));
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db
						.update(services)
						.set({ volumePath: "/data" })
						.where(eq(services.id, "data"));
					yield* db
						.update(services)
						.set({ variables: `HOST=${toReference("blog", "PRIVATE_HOST")}` })
						.where(eq(services.id, "blog"));
					yield* db.insert(services).values({
						projectId: "api",
						name: "web",
						kind: "site",
						source: { _tag: "Image", image: "nginx" },
						variables: `API_HOST=${toReference("api", "PRIVATE_HOST")}`,
						column: 1,
						row: 0,
					});
				}),
			);

			const moved = [
				["blog", "live", "blog-gone"],
				["data", "live", "data-gone"],
				["api", "live", "api-gone"],
				["blog", "running", "blog-spare"],
			];
			expect(yield* live.mutation(sweepLive)).toEqual(moved);

			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db
						.update(deployments)
						.set({ status: "failed" })
						.where(eq(deployments.status, "running"));
				}),
			);
			expect(yield* live.mutation(sweepLive)).toEqual([
				...moved.slice(0, 3),
				["blog", "failed", "blog-spare"],
			]);
		}).pipe(
			Effect.provide(
				buildImage
					.toLayer({
						run: () =>
							Effect.succeed({
								port: null,
								sandboxId: "test",
								savesCache: false,
							}),
						onFailure: () => Effect.void,
					})
					.pipe(Layer.provideMerge(Database), Layer.provide(Config)),
			),
			Effect.scoped,
			Effect.runPromise,
		),
	30_000,
);

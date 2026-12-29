import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { eq, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, serverHeartbeats, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { moveStranded } from "./move-stranded";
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

const saveDeployment = Effect.gen(function* () {
	const db = yield* Writer;
	const id = "shop";
	yield* db.insert(organizations).values({
		id,
		name: id,
		slug: id,
		createdAt: sql`now()`,
	});
	yield* db.insert(projects).values({ id, organizationId: id, name: id });
	yield* db.insert(servers).values([
		{
			id: "gone",
			organizationId: id,
			name: "gone",
			status: "offline",
			credentialHash: "gone",
		},
		{
			id: "spare",
			organizationId: id,
			name: "spare",
			status: "offline",
			credentialHash: "spare",
		},
	]);
	yield* db
		.insert(serverHeartbeats)
		.values({ serverId: "gone", seenAt: sql`now() - interval '6 minutes'` });
	yield* db.insert(services).values({
		id,
		projectId: id,
		name: id,
		kind: "api",
		source: { _tag: "Image", image: "nginx" },
		serverIds: ["gone"],
		column: 0,
		row: 0,
	});
	yield* db.insert(deployments).values({
		id,
		serviceId: id,
		serverId: "gone",
		image: "nginx",
		build: pending,
		deploy: yield* beginPhase("gone"),
		start: pending,
	});
});

const sweep = Effect.gen(function* () {
	const db = yield* Writer;
	yield* moveStranded();
	const [deployment] = yield* db.select().from(deployments);
	return [deployment?.serverId, deployment?.deploy.status];
});

test(
	"a deployment leaves a server that went away, or waits for one",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveDeployment);
			expect(yield* live.mutation(sweep)).toEqual([null, "waiting"]);

			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db.update(deployments).set({ serverId: "gone" });
					yield* db
						.update(servers)
						.set({ status: "online" })
						.where(eq(servers.id, "spare"));
				}),
			);
			expect(yield* live.mutation(sweep)).toEqual(["spare", "running"]);
		}).pipe(
			Effect.provide(Database.pipe(Layer.provide(Config))),
			Effect.scoped,
			Effect.runPromise,
		),
	30_000,
);

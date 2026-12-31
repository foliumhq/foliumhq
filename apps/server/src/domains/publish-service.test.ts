import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { buildImage } from "../builds/build-image";
import { findDesired } from "../daemon/find-desired";
import { handleReport } from "../daemon/handle-report";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";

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
				APPS_DOMAIN: "folium.run",
				CLOUDFLARE_API_TOKEN: "test",
				RELAY_ADDRESS: "203.0.113.1",
				RELAY_SECRET: "test",
			}),
		),
	),
);

const Server = buildImage
	.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	})
	.pipe(Layer.provideMerge(Database), Layer.provideMerge(Config));

const id = "shop";

const saveApi = Effect.gen(function* () {
	const db = yield* Writer;
	yield* db.delete(organizations);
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
		column: 0,
		row: 0,
	});
	for (const server of ["first", "second"]) {
		yield* db.insert(servers).values({
			id: server,
			organizationId: id,
			name: server,
			status: "online",
			credentialHash: server,
		});
	}
});

const deployTo = Effect.fn(function* (
	serverId: string,
	status: "running" | "replaced" = "running",
) {
	const db = yield* Writer;
	yield* db.insert(deployments).values({
		id: serverId,
		serviceId: id,
		serverId,
		status,
		image: id,
		build: pending,
		deploy: pending,
		start: pending,
	});
});

const goLive = Effect.fn(function* (serverId: string) {
	yield* deployTo(serverId);
	yield* handleReport(serverId, {
		_tag: "Progress",
		deploymentId: serverId,
		step: "live",
	});
	const desired = yield* Effect.forEach(["first", "second"], findDesired);
	return desired.map((server) =>
		server?.relay?.domains.map(({ name }) => name),
	);
});

test(
	"an API that was live without an address stays private when it’s restored",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveApi);
			yield* live.mutation(deployTo("first", "replaced"));
			expect(yield* live.mutation(goLive("second"))).toEqual([[], []]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a first deploy gets an address through the relay, and a move takes it along",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const address = ["shop.folium.run"];
			yield* live.mutation(saveApi);
			expect(yield* live.mutation(goLive("first"))).toEqual([address, []]);
			expect(yield* live.mutation(goLive("second"))).toEqual([[], address]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

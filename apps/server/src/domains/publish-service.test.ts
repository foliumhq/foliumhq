import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { buildImage } from "../builds/build-image";
import { handleReport } from "../daemon/handle-report";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { publishDomain } from "./publish-domain";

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
			}),
		),
	),
);

const Server = Layer.mergeAll(
	buildImage.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	publishDomain.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
).pipe(Layer.provideMerge(Database), Layer.provideMerge(Config));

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

const report = Effect.fn(function* (
	serverId: string,
	step: "pulling" | "live",
) {
	const db = yield* Writer;
	yield* handleReport(serverId, {
		_tag: "Progress",
		deploymentId: serverId,
		step,
	});
	const [domain] = yield* db.select().from(domains);
	const scheduled = yield* db.execute(sql`select id from live_actions`);
	return { serverId: domain?.serverId, published: scheduled.rowCount };
});

test(
	"an API that was live without an address stays private when it’s restored",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveApi);
			yield* live.mutation(deployTo("first", "replaced"));
			yield* live.mutation(deployTo("second"));
			const unpublished = { serverId: undefined, published: 0 };
			expect(yield* live.mutation(report("second", "pulling"))).toEqual(
				unpublished,
			);
			expect(yield* live.mutation(report("second", "live"))).toEqual(
				unpublished,
			);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a first deploy gets its address once, and a move keeps the old server until the new one is live",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveApi);
			yield* live.mutation(deployTo("first"));
			const once = { serverId: "first", published: 1 };
			expect(yield* live.mutation(report("first", "pulling"))).toEqual(once);
			expect(yield* live.mutation(report("first", "live"))).toEqual(once);

			yield* live.mutation(deployTo("second"));
			expect(yield* live.mutation(report("second", "pulling"))).toEqual(once);
			expect(yield* live.mutation(report("second", "live"))).toEqual({
				serverId: "second",
				published: 2,
			});
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

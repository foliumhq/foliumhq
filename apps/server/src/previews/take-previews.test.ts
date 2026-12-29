import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { previews } from "../db/preview-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { Cloudflare } from "../domains/cloudflare";
import { takePreviews } from "./take-previews";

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

const Site = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) =>
		Effect.succeed(
			HttpClientResponse.fromWeb(
				request,
				new Response("", { headers: { "content-type": "text/html" } }),
			),
		),
	),
);

const deploy = Effect.fn(function* (id: string, minute: number) {
	const db = yield* Writer;
	yield* db.insert(deployments).values({
		id,
		serviceId: "shop",
		status: "live",
		build: pending,
		deploy: pending,
		start: pending,
		createdAt: sql`now() + ${minute} * interval '1 minute'`,
	});
});

const saveMovingSite = Effect.gen(function* () {
	const db = yield* Writer;
	const id = "shop";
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
		kind: "site",
		source: { _tag: "Image", image: "nginx" },
		column: 0,
		row: 0,
	});
	yield* db.insert(domains).values({
		serviceId: id,
		name: "shop.folium.run",
		isFolium: true,
		status: "live",
	});
	yield* deploy("old", 0);
	yield* deploy("new", 1);
});

test("each deployment is pictured once, and a failure keeps the last picture", () => {
	let attempts = 0;
	const Camera = Layer.effect(
		Cloudflare,
		Effect.gen(function* () {
			return {
				...(yield* Cloudflare),
				takeScreenshot: () =>
					Effect.suspend(() => {
						attempts += 1;
						return attempts === 1
							? Effect.succeed(Buffer.from("picture"))
							: Effect.timeout(Effect.never, 0);
					}),
			};
		}),
	).pipe(Layer.provide(Cloudflare.layer));

	return Effect.gen(function* () {
		const live = yield* Live;
		const sweepTwice = Effect.gen(function* () {
			yield* takePreviews();
			yield* takePreviews();
			const [preview] = yield* live.read(
				Effect.gen(function* () {
					const db = yield* Reader;
					return yield* db.select().from(previews);
				}),
			);
			return [attempts, preview?.deploymentId, preview?.image?.toString()];
		});

		yield* live.mutation(saveMovingSite);
		expect(yield* sweepTwice).toEqual([1, "new", "picture"]);
		yield* live.mutation(deploy("newer", 2));
		expect(yield* sweepTwice).toEqual([2, "newer", "picture"]);
	}).pipe(
		Effect.provide(
			Layer.mergeAll(Database, Camera).pipe(
				Layer.provideMerge(Layer.mergeAll(Site, Config)),
			),
		),
		Effect.runPromise,
	);
}, 20_000);

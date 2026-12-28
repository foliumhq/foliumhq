import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { asc, sql } from "drizzle-orm";
import { ConfigProvider, DateTime, Effect, Layer } from "effect";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { retireMoved } from "./retire-moved";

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

const saveMovedSite = Effect.gen(function* () {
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
	for (const [index, server] of ["old", "new"].entries()) {
		yield* db.insert(servers).values({
			id: server,
			organizationId: id,
			name: server,
			status: "online",
			credentialHash: server,
		});
		yield* db.insert(deployments).values({
			id: server,
			serviceId: id,
			serverId: server,
			status: "live",
			build: pending,
			deploy: pending,
			start: pending,
			createdAt: sql`now() + ${index} * interval '1 minute'`,
		});
	}
	yield* db.insert(domains).values({
		serviceId: id,
		serverId: "new",
		name: "shop.folium.run",
		isFolium: true,
		status: "issuing",
	});
});

test(
	"a moved site keeps its old copy until everyone reaches the new one",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveMovedSite);
			const sweep = (domain: Partial<typeof domains.$inferSelect>) =>
				live.mutation(
					Effect.gen(function* () {
						const db = yield* Writer;
						yield* db.update(domains).set(domain);
						yield* retireMoved();
						const rows = yield* db
							.select()
							.from(deployments)
							.orderBy(asc(deployments.createdAt));
						return rows.map(({ status }) => status);
					}),
				);

			expect(yield* sweep({ status: "issuing" })).toEqual(["live", "live"]);
			const now = yield* DateTime.now;
			const tenMinutesAgo = DateTime.subtract(now, { minutes: 10 });
			expect(
				yield* sweep({ status: "live", publishedAt: DateTime.toDateUtc(now) }),
			).toEqual(["live", "live"]);
			expect(
				yield* sweep({ publishedAt: DateTime.toDateUtc(tenMinutesAgo) }),
			).toEqual(["replaced", "live"]);
		}).pipe(
			Effect.provide(Database.pipe(Layer.provide(Config))),
			Effect.runPromise,
		),
	20_000,
);

import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { DomainsRpc } from "@foliumhq/api/domain";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { eq, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { RpcTest } from "effect/rpc";
import { buildImage } from "../builds/build-image";
import { removeCache } from "../builds/remove-cache";
import { findDesired } from "../daemon/find-desired";
import { handleReport } from "../daemon/handle-report";
import { members, organizations, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { domains, removedAddresses } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { purgeDeleted } from "../deletion/purge-deleted";
import { pending } from "../deployments/phase";
import { DomainsLive } from "./domains-live";
import { findRoutes } from "./find-routes";
import { holdAddresses } from "./hold-addresses";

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
	.pipe(
		Layer.merge(
			removeCache.toLayer({
				run: () => Effect.never,
				onFailure: () => Effect.void,
			}),
		),
		Layer.merge(DomainsLive),
		Layer.provideMerge(Database),
		Layer.provideMerge(Config),
	);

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
		port: 3000,
		serverIds: ["first"],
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
	return desired.map((server) => server?.relay?.domains);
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

const signIn = Effect.gen(function* () {
	const live = yield* Live;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db
				.insert(users)
				.values({ id, name: id, email: id, emailVerified: true });
			yield* db.insert(members).values({
				id,
				organizationId: id,
				userId: id,
				role: "owner",
				createdAt: sql`now()`,
			});
		}),
	);
	return yield* RpcTest.makeClient(DomainsRpc).pipe(
		Effect.provideService(Auth, (effect) =>
			Effect.provideService(effect, CurrentUser, { id, isAgent: false }),
		),
	);
});

test(
	"only its owner gets a removed address back, until it’s released after 30 days",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const findAddresses = live.read(
				Effect.gen(function* () {
					const db = yield* Reader;
					return yield* db.select().from(domains);
				}),
			);
			const name = "shop.folium.run";
			yield* live.mutation(saveApi);
			yield* live.mutation(goLive("first"));
			const client = yield* signIn;
			const [first] = yield* findAddresses;
			yield* client.RemoveDomain({ domainId: first?.id ?? "" });
			expect(yield* live.read(findRoutes())).toEqual({});
			yield* client.AddDomain({ serviceId: id, name });
			expect(yield* live.read(findRoutes())).toEqual({ [name]: "first" });

			yield* live.mutation(holdAddresses(eq(services.id, id)));
			yield* live.mutation(saveApi);
			expect(yield* live.mutation(goLive("first"))).toEqual([
				[expect.stringMatching(/^shop-[0-9a-f]{6}\.folium\.run$/)],
				[],
			]);

			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db.update(removedAddresses).set({ releaseAt: sql`now()` });
				}),
			);
			yield* purgeDeleted();
			yield* live.mutation(saveApi);
			expect(yield* live.mutation(goLive("first"))).toEqual([[name], []]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

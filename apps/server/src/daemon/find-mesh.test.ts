import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { findDesired } from "./find-desired";
import { saveMesh } from "./save-mesh";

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

const organizationId = "ana";

const saveServers = Effect.gen(function* () {
	const db = yield* Writer;
	yield* db.insert(organizations).values({
		id: organizationId,
		name: organizationId,
		slug: organizationId,
		createdAt: sql`now()`,
	});
	yield* db.insert(servers).values(
		["home", "cloud", "idle"].map((id) => ({
			id,
			organizationId,
			name: id,
			status: "online" as const,
			credentialHash: id,
			address: `${id}-address`,
		})),
	);
});

const saveProject = Effect.fn(function* (
	projectId: string,
	apps: Readonly<Record<string, string>>,
) {
	const db = yield* Writer;
	yield* db
		.insert(projects)
		.values({ id: projectId, organizationId, name: projectId });
	for (const [name, serverId] of Object.entries(apps)) {
		const id = `${projectId}-${name}`;
		yield* db.insert(services).values({
			id,
			projectId,
			name,
			kind: "api",
			source: { _tag: "Image", image: "nginx" },
			column: 0,
			row: 0,
		});
		yield* db.insert(deployments).values({
			serviceId: id,
			serverId,
			image: "nginx",
			status: "live",
			build: pending,
			deploy: pending,
			start: pending,
		});
	}
});

const saveDomain = Effect.fn(function* (serviceId: string, name: string) {
	const db = yield* Writer;
	yield* db.insert(domains).values({
		serviceId,
		serverId: "cloud",
		name,
		isFolium: false,
		status: "live",
		pointsHere: true,
	});
});

test(
	"a server only learns about apps that share a project with its own",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(saveServers);
			yield* live.mutation(saveProject("shop", { web: "home", api: "cloud" }));
			yield* live.mutation(
				saveProject("secret", { vault: "cloud", admin: "idle" }),
			);
			yield* live.mutation(saveDomain("shop-api", "api.shop.com"));
			yield* live.mutation(saveDomain("secret-vault", "vault.secret.com"));
			for (const id of ["home", "cloud", "idle"]) {
				yield* live.mutation(
					saveMesh(id, {
						publicKey: `${id}-key`,
						localAddress: "192.168.0.2",
					}),
				);
			}
			const home = yield* Effect.fromNullishOr(
				yield* live.read(findDesired("home")),
			);
			const cloud = yield* Effect.fromNullishOr(
				yield* live.read(findDesired("cloud")),
			);
			const getAddress = (name: string) =>
				[...home.workloads, ...cloud.workloads].find(
					(workload) => workload.name === name,
				)?.privateAddress ?? "";

			expect(home.mesh.peers.map(({ publicKey }) => publicKey)).toEqual([
				"cloud-key",
			]);
			expect(home.mesh.networks.map(({ hosts }) => hosts)).toEqual([
				{
					api: getAddress("api"),
					"api.folium.internal": getAddress("api"),
				},
			]);
			const addresses = cloud.mesh.peers.map(({ address }) => address);
			expect(
				cloud.mesh.networks.map(({ projectId, peers }) => [
					projectId,
					...peers,
				]),
			).toEqual([
				["shop", ...addresses.slice(0, 1)],
				["secret", ...addresses.slice(1)],
			]);
			expect(cloud.mesh.networks[0]?.hosts).toEqual({
				web: getAddress("web"),
				"web.folium.internal": getAddress("web"),
			});
			const proxyAddress = cloud.mesh.networks[0]?.proxyAddress ?? "";
			expect(proxyAddress).toStartWith("10.");
			expect(home.mesh.domains).toEqual([
				{ projectId: "shop", name: "api.shop.com", proxyAddress },
			]);
			expect(getAddress("api")).toStartWith("10.");
			expect(getAddress("api")).not.toBe(getAddress("web"));
		}).pipe(
			Effect.provide(Database.pipe(Layer.provide(Config))),
			Effect.runPromise,
		),
	20_000,
);

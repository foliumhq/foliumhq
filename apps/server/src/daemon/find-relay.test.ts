import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { PublicPortsRpc } from "@foliumhq/api/public-port";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { eq, isNull, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { changeAccess, openAccess } from "../databases/public-access";
import { members, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { publicPorts } from "../db/port-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { findRoutes } from "../domains/find-routes";
import { PublicPortsLive } from "../ports/public-ports-live";
import { readProjects } from "../projects/read-projects";
import { findDesired } from "./find-desired";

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
				RELAY_ADDRESS: "203.0.113.7,198.51.100.9",
				RELAY_SECRET: "test",
			}),
		),
	),
);

const Server = PublicPortsLive.pipe(
	Layer.provideMerge(Database),
	Layer.provideMerge(Config),
);

const saveGame = Effect.fn(function* (id: string) {
	const db = yield* Writer;
	yield* db
		.insert(users)
		.values({ id, name: id, email: id, emailVerified: true });
	yield* createWorkspace(id);
	const [member] = yield* db
		.select()
		.from(members)
		.where(eq(members.userId, id));
	const { organizationId = "" } = member ?? {};
	yield* db.insert(projects).values({ id, organizationId, name: id });
	yield* db.insert(services).values({
		id,
		projectId: id,
		name: id,
		kind: "api",
		source: { _tag: "Image", image: "game" },
		column: 0,
		row: 0,
	});
	return organizationId;
});

const signIn = Effect.fn(function* (id: string) {
	const live = yield* Live;
	const organizationId = yield* live.mutation(saveGame(id));
	const client = yield* RpcTest.makeClient(PublicPortsRpc).pipe(
		Effect.provideService(Auth, (effect) =>
			Effect.provideService(effect, CurrentUser, { id, isAgent: false }),
		),
	);
	const open = client.OpenPort({ serviceId: id, protocol: "tcp", port: 25565 });
	return { client, open, organizationId };
});

const deployTo = Effect.fn(function* (
	{ serviceId, organizationId }: Record<"serviceId" | "organizationId", string>,
	id: string,
) {
	const db = yield* Writer;
	yield* db.insert(servers).values({
		id,
		organizationId,
		name: id,
		status: "online",
		credentialHash: id,
	});
	yield* db.insert(deployments).values({
		id,
		serviceId,
		serverId: id,
		image: "game",
		status: "live",
		build: pending,
		deploy: pending,
		start: pending,
	});
});

test(
	"a closed port stays with its owner, and only the newest server serves it",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const ana = yield* signIn("ana");
			const bob = yield* signIn("bob");
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db.execute(sql`
						insert into ${publicPorts} (protocol, port, public_port)
						select 'tcp', 1, number from generate_series(20000, 29998) as number`);
				}),
			);

			const { portId } = yield* ana.open;
			const stolen = yield* Effect.flip(bob.client.ClosePort({ portId }));
			expect(stolen._tag).toBe("NotFound");
			yield* ana.client.ClosePort({ portId });
			expect((yield* Effect.flip(bob.open))._tag).toBe("Unavailable");
			expect(yield* ana.open).toEqual({ portId });

			const { organizationId } = ana;
			const game = { serviceId: "ana", organizationId };
			yield* live.mutation(deployTo(game, "old"));
			yield* live.mutation(deployTo(game, "new"));
			const findPorts = Effect.fn(function* (serverId: string) {
				const desired = yield* live.read(findDesired(serverId));
				return desired?.relay?.ports.map(({ publicPort }) => publicPort);
			});
			expect(yield* findPorts("old")).toEqual([]);
			expect(yield* findPorts("new")).toEqual([29_999]);

			expect(yield* live.read(findRoutes())).toEqual({ "tcp:29999": "new" });
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a server can’t claim an old domain someone else now has, but still serves it on its own ports",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const claim = Effect.fn(function* (id: string, isDirect: boolean) {
				const db = yield* Writer;
				const organizationId = yield* saveGame(id);
				yield* deployTo({ serviceId: id, organizationId }, id);
				yield* db.insert(domains).values({
					serviceId: id,
					serverId: id,
					name: "shop.com",
					isFolium: false,
					isDirect,
					status: isDirect ? "live" : "waiting-dns",
				});
			});
			const findDomains = Effect.gen(function* () {
				const desired = yield* live.read(findDesired("seller"));
				return {
					relayed: desired?.relay?.domains,
					direct: desired?.workloads[0]?.directDomains,
				};
			});
			const direct = ["shop.com"];
			yield* live.mutation(claim("seller", true));
			expect(yield* findDomains).toEqual({ relayed: ["shop.com"], direct });
			yield* live.mutation(claim("buyer", false));
			expect(yield* findDomains).toEqual({ relayed: [], direct });
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a port shows the closest relay only once every server can use it",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const { client, organizationId } = yield* signIn("eve");
			const game = { serviceId: "eve", organizationId };
			yield* live.mutation(deployTo(game, "outdated"));
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db.update(deployments).set({ status: "replaced" });
				}),
			);
			yield* live.mutation(deployTo(game, "updated"));
			yield* client.OpenPort({ serviceId: "eve", protocol: "udp", port: 1 });
			const measure = Effect.fn(function* (serverId: string) {
				const db = yield* Writer;
				yield* db
					.update(servers)
					.set({ closestRelay: "198.51.100.9" })
					.where(eq(servers.id, serverId));
			});
			const findHost = live.read(
				Effect.gen(function* () {
					const db = yield* Reader;
					const found = yield* db
						.select()
						.from(projects)
						.where(eq(projects.id, "eve"));
					const [project] = yield* readProjects(found);
					const [port] = project?.services[0]?.publicPorts ?? [];
					return port?.address.split(":")[0];
				}),
			);
			yield* live.mutation(measure("updated"));
			expect(yield* findHost).toBe("203.0.113.7");
			yield* live.mutation(measure("outdated"));
			expect(yield* findHost).toBe("198.51.100.9");
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a public database never opens as a plain port, and its port forgets the login",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const { open, organizationId } = yield* signIn("zoe");
			yield* live.mutation(
				deployTo({ serviceId: "zoe", organizationId }, "db"),
			);
			const asZoe = Effect.provideService(CurrentUser, {
				id: "zoe",
				isAgent: false,
			});
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db.delete(publicPorts).where(isNull(publicPorts.userId));
					yield* db
						.update(services)
						.set({ port: 5432 })
						.where(eq(services.id, "zoe"));
				}),
			);
			const { publicPort } = yield* live.mutation(
				openAccess("zoe", { login: "folium_1", password: "secret" }).pipe(
					asZoe,
				),
			);
			const allow = { allowedIps: ["203.0.113.7", "198.51.100.0/24"] };
			yield* live.mutation(changeAccess("zoe", allow).pipe(asZoe));
			const findOwn = live
				.read(findRoutes())
				.pipe(
					Effect.map((routes) =>
						Object.fromEntries(
							Object.entries(routes).filter(([name]) =>
								name.endsWith(`:${publicPort}`),
							),
						),
					),
				);
			expect(yield* findOwn).toEqual({
				[`postgres:${publicPort}`]: "db",
				[`allowed:${publicPort}`]: "203.0.113.7 198.51.100.0/24",
			});

			yield* live.mutation(
				changeAccess("zoe", { serviceId: null }).pipe(asZoe),
			);
			expect(yield* findOwn).toEqual({});
			yield* open;
			expect(yield* findOwn).toEqual({ [`tcp:${publicPort}`]: "db" });
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

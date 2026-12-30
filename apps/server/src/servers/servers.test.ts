import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { ServersRpc } from "@foliumhq/api/server";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { asc, eq, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { buildImage } from "../builds/build-image";
import { hashToken } from "../daemon/hash-token";
import { registerServer } from "../daemon/register-server";
import { members, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { installTokens, servers } from "../db/deploy-tables";
import { CheckHostnameLive } from "./check-hostname";
import { ServersLive } from "./servers-live";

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
				OPENROUTER_API_KEY: "test",
			}),
		),
	),
);

const Jev = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) =>
		Effect.succeed(
			HttpClientResponse.fromWeb(
				request,
				Response.json({ answers: { isGenerated: { noul: 0.96 } } }),
			),
		).pipe(Effect.delay("300 millis")),
	),
);

const Builds = buildImage.toLayer({
	run: () => Effect.never,
	onFailure: () => Effect.void,
});

const Server = Layer.merge(ServersLive, CheckHostnameLive).pipe(
	Layer.provideMerge(Builds),
	Layer.provide(Jev),
	Layer.provideMerge(Database),
	Layer.provideMerge(Config),
);

const signIn = Effect.fn(function* (id: string) {
	const live = yield* Live;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db.insert(users).values({ id, name: id, email: id });
			yield* createWorkspace(id);
		}),
	);
	return yield* RpcTest.makeClient(ServersRpc).pipe(
		Effect.provideService(Auth, (effect) =>
			Effect.provideService(effect, CurrentUser, { id, isAgent: false }),
		),
	);
});

const register = Effect.fn(function* (
	userId: string,
	hostname: string,
	vendor?: string,
) {
	const db = yield* Writer;
	const [member] = yield* db
		.select()
		.from(members)
		.where(eq(members.userId, userId));
	yield* db.insert(installTokens).values({
		tokenHash: hashToken(hostname),
		organizationId: member?.organizationId ?? "",
		expiresAt: sql`now() + interval '1 day'`,
	});
	yield* registerServer({
		token: hostname,
		credential: hostname,
		hostname,
		vendor,
		cpus: 1,
		memoryMegabytes: 1024,
	});
});

const readServers = Effect.gen(function* () {
	const db = yield* Reader;
	return yield* db.select().from(servers).orderBy(asc(servers.createdAt));
});

test(
	"servers get distinct readable names that only their owner can change",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const ana = yield* signIn("ana");
			const bob = yield* signIn("bob");
			for (const hostname of [
				"ip-172-31-5-12.eu-central-1.compute.internal",
				"ip-172-31-9-40",
				"localhost",
			]) {
				yield* live.mutation(register("ana", hostname));
			}
			const saved = yield* live.read(readServers);
			expect(saved.map(({ name }) => name)).toEqual(["aws", "aws-2", "server"]);

			const serverId = saved[0]?.id ?? "";
			const stolen = yield* Effect.flip(
				bob.RenameServer({ serverId, name: "mine" }),
			);
			expect(stolen._tag).toBe("NotFound");
			const taken = yield* Effect.flip(
				ana.RenameServer({ serverId, name: "aws-2" }),
			);
			expect(taken._tag).toBe("Unavailable");
			yield* ana.RenameServer({ serverId, name: " tokyo " });
			const [renamed] = yield* live.read(readServers);
			expect(renamed?.name).toBe("tokyo");
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a made-up hostname is replaced, unless its owner renamed the server first",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const carol = yield* signIn("carol");
			yield* live.mutation(register("carol", "vps-3f2a1b9c", "Hetzner"));
			yield* live.mutation(register("carol", "vps-c81e9f2d", "Hetzner"));
			const readNames = live
				.read(readServers)
				.pipe(Effect.map((saved) => saved.slice(-2)));
			const [first] = yield* readNames;
			yield* carol.RenameServer({ serverId: first?.id ?? "", name: "tokyo" });
			yield* Effect.sleep("2 seconds");
			expect((yield* readNames).map(({ name }) => name)).toEqual([
				"tokyo",
				"hetzner",
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

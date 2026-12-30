import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { ServersRpc } from "@foliumhq/api/server";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { eq, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { buildImage } from "../builds/build-image";
import { hashToken } from "../daemon/hash-token";
import { registerServer } from "../daemon/register-server";
import { members, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { installTokens, servers } from "../db/deploy-tables";
import { organizationPlans } from "../db/plan-tables";
import { checkHostname } from "../servers/check-hostname";
import { ServersLive } from "../servers/servers-live";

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
				AUTUMN_SECRET_KEY: "test",
				AUTUMN_WEBHOOK_SECRET: "test",
			}),
		),
	),
);

const Workers = Layer.mergeAll(
	buildImage.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	checkHostname.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
);

const Server = ServersLive.pipe(
	Layer.provideMerge(Workers),
	Layer.provideMerge(Database),
	Layer.provideMerge(Config),
);

const saveOrganization = Effect.fn(function* (name: string) {
	const db = yield* Writer;
	yield* db.insert(users).values({ id: name, name, email: name });
	yield* createWorkspace(name);
	const [member] = yield* db
		.select()
		.from(members)
		.where(eq(members.userId, name));
	return member?.organizationId ?? "";
});

const saveToken = Effect.fn(function* (organizationId: string, token: string) {
	const db = yield* Writer;
	yield* db.insert(installTokens).values({
		tokenHash: hashToken(token),
		organizationId,
		expiresAt: sql`now() + interval '1 day'`,
	});
});

const findServer = Effect.fn(function* (credential: string) {
	const db = yield* Writer;
	const [server] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.credentialHash, hashToken(credential)));
	return { id: "", credentialHash: "", ...server };
});

test(
	"a full plan refuses new servers until it has room, and stops none that is connected",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const organizationId = yield* live.mutation(saveOrganization("ana"));
			const client = yield* RpcTest.makeClient(ServersRpc).pipe(
				Effect.provideService(Auth, (effect) =>
					Effect.provideService(effect, CurrentUser, {
						id: "ana",
						isAgent: false,
					}),
				),
			);
			const register = (token: string, previousCredentialHash?: string) =>
				live.mutation(
					registerServer({
						token,
						credential: token,
						hostname: token,
						cpus: 1,
						memoryMegabytes: 1024,
						...(previousCredentialHash !== undefined && {
							previousCredentialHash,
						}),
					}),
				);
			for (const token of ["first", "again", "second", "third"]) {
				yield* live.mutation(saveToken(organizationId, token));
			}

			yield* register("first");
			const { credentialHash } = yield* live.mutation(findServer("first"));
			yield* register("again", credentialHash);
			expect((yield* Effect.flip(register("second")))._tag).toBe(
				"ServerLimitReached",
			);

			const elsewhere = yield* live.mutation(saveOrganization("bob"));
			yield* live.mutation(saveToken(elsewhere, "bobs"));
			yield* register("bobs");
			const bobs = yield* live.mutation(findServer("bobs"));
			expect(
				(yield* Effect.flip(register("second", bobs.credentialHash)))._tag,
			).toBe("TokenExpired");

			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db
						.insert(organizationPlans)
						.values({ organizationId, plan: "hobby", serverLimit: 2 });
				}),
			);
			yield* register("second");

			const { id: serverId } = yield* live.mutation(findServer("second"));
			yield* client.DeleteServer({ serverId });
			yield* register("third");
			expect(
				(yield* Effect.flip(client.RestoreServer({ serverId })))._tag,
			).toBe("Unavailable");
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

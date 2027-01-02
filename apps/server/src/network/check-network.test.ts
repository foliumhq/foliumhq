import { afterAll, beforeAll, expect, test } from "bun:test";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer } from "effect";
import { hashToken } from "../daemon/hash-token";
import { organizations } from "../db/auth-tables";
import { Database } from "../db/database";
import { installTokens, servers } from "../db/deploy-tables";
import { checkNetwork } from "./check-network";
import { findRefused } from "./find-refused";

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
				DISCOVERY_ADDRESSES: "127.0.0.1:1,127.0.0.1:2",
			}),
		),
	),
);

const save = Effect.gen(function* () {
	const db = yield* Writer;
	yield* db.insert(organizations).values(
		["ana", "ben"].map((id) => ({
			id,
			name: id,
			slug: id,
			createdAt: sql`now()`,
		})),
	);
	yield* db.insert(installTokens).values(
		[
			{ tokenHash: hashToken("token") },
			{ tokenHash: hashToken("fix"), replaces: hashToken("token") },
		].map((token) => ({
			...token,
			organizationId: "ana",
			expiresAt: sql`now() + interval '1 day'`,
		})),
	);
	yield* db.insert(servers).values(
		[
			{ id: "home", organizationId: "ana" },
			{ id: "office", organizationId: "ben" },
		].map(({ id, organizationId }) => ({
			id,
			organizationId,
			name: id,
			status: "online" as const,
			credentialHash: id,
		})),
	);
});

const changing = { a: "203.0.113.7:1024", b: "203.0.113.7:31877" };
const stable = { a: "203.0.113.7:51840", b: "203.0.113.7:51840" };

test(
	"only a new server on a network that can’t work is refused, and it can retry",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			yield* live.mutation(save);
			const check = (
				answers: Readonly<Record<string, string | null>>,
				previousCredentialHash?: string,
			) =>
				checkNetwork({
					token: "token",
					hostname: "nas",
					previousCredentialHash,
					answers,
				}).pipe(Effect.map(({ problem }) => problem !== null));
			const countRefused = live
				.read(Effect.flatMap(Reader, () => findRefused("ana")))
				.pipe(Effect.map((refused) => refused.length));

			expect(yield* check(changing)).toBe(true);
			expect(yield* countRefused).toBe(1);
			expect(yield* check(changing, "home")).toBe(false);
			expect(yield* check({ a: null, b: null }, "home")).toBe(false);
			expect(yield* check(changing, "office")).toBe(true);
			expect(yield* check({ a: null, b: null })).toBe(false);
			expect(yield* check(stable)).toBe(false);
			expect(yield* countRefused).toBe(0);

			expect(yield* check(changing)).toBe(true);
			yield* checkNetwork({
				token: "fix",
				hostname: "nas-2",
				answers: stable,
			});
			expect(yield* countRefused).toBe(0);
		}).pipe(
			Effect.provide(Database.pipe(Layer.provideMerge(Config))),
			Effect.runPromise,
		),
	20_000,
);

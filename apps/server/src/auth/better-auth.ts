import { Live } from "@foliumhq/live/live";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins/bearer";
import { deviceAuthorization } from "better-auth/plugins/device-authorization";
import { organization } from "better-auth/plugins/organization";
import { drizzle } from "drizzle-orm/bun-sql";
import { Context, Effect, Layer, Option, Redacted } from "effect";
import { ServerConfig } from "../config";
import * as authTables from "../db/auth-tables";
import { createWorkspace } from "./create-workspace";

const make = Effect.gen(function* () {
	const live = yield* Live;
	const runPromise = Effect.runPromiseWith(yield* Effect.context());
	const { publicUrl, authSecret, databaseUrl, hasPasswordSignIn, gitHub } =
		yield* ServerConfig;
	const db = yield* Effect.acquireRelease(
		Effect.sync(() => drizzle(Redacted.value(databaseUrl))),
		({ $client }) => Effect.ignore(Effect.tryPromise(() => $client.close())),
	);

	return betterAuth({
		baseURL: publicUrl.origin,
		secret: Redacted.value(authSecret),
		database: drizzleAdapter(db, {
			provider: "pg",
			schema: authTables,
			usePlural: true,
			transaction: true,
		}),
		emailAndPassword: { enabled: hasPasswordSignIn },
		socialProviders: Option.match(gitHub, {
			onNone: () => ({}),
			onSome: ({ clientId, clientSecret }) => ({
				github: { clientId, clientSecret: Redacted.value(clientSecret) },
			}),
		}),
		session: {
			additionalFields: {
				isCli: { type: "boolean", defaultValue: false, input: false },
			},
		},
		plugins: [
			organization(),
			bearer(),
			deviceAuthorization({
				verificationUri: "/device",
				validateClient: (clientId) => clientId === "folium-cli",
			}),
		],
		rateLimit: { customRules: { "/device": { window: 60, max: 30 } } },
		databaseHooks: {
			session: {
				create: {
					before: (session, context) =>
						Promise.resolve({
							data: { ...session, isCli: context?.path === "/device/token" },
						}),
					after: ({ userId }) =>
						runPromise(live.mutation(createWorkspace(userId))),
				},
			},
		},
	});
});

export class BetterAuth extends Context.Service<
	BetterAuth,
	Effect.Success<typeof make>
>()("server/auth/BetterAuth") {
	static readonly layer = Layer.effect(BetterAuth, make);
}

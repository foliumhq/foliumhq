import { Live } from "@foliumhq/live/live";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins/bearer";
import { deviceAuthorization } from "better-auth/plugins/device-authorization";
import { drizzle } from "drizzle-orm/bun-sql";
import { Cache, Context, Effect, Layer, Option, Redacted } from "effect";
import type { HttpServerRequest } from "effect/http";
import { ServerConfig } from "../config";
import * as authTables from "../db/auth-tables";
import { GitHubApp } from "../github/github-app";
import { createWorkspace } from "./create-workspace";

type GitHubSignIn = Effect.Success<GitHubApp["Service"]["current"]>;

const make = Effect.gen(function* () {
	const live = yield* Live;
	const runPromise = Effect.runPromiseWith(yield* Effect.context());
	const gitHubApp = yield* GitHubApp;
	const { publicUrl, authSecret, databaseUrl, hasPasswordSignIn } =
		yield* ServerConfig;
	const db = yield* Effect.acquireRelease(
		Effect.sync(() => drizzle(Redacted.value(databaseUrl))),
		({ $client }) => Effect.ignore(Effect.tryPromise(() => $client.close())),
	);

	const build = (gitHub: GitHubSignIn) =>
		betterAuth({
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
			account: {
				encryptOAuthTokens: true,
				accountLinking: { allowDifferentEmails: true },
			},
			disabledPaths: ["/get-access-token", "/refresh-token"],
			session: {
				additionalFields: {
					isCli: { type: "boolean", defaultValue: false, input: false },
				},
			},
			plugins: [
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
	const instances = yield* Cache.make({
		capacity: 1,
		lookup: (gitHub: GitHubSignIn) => Effect.sync(() => build(gitHub)),
	});

	const current = Effect.flatMap(gitHubApp.current, (gitHub) =>
		Cache.get(instances, gitHub),
	);

	const findUserId = Effect.fn("BetterAuth.findUserId")(function* ({
		headers,
	}: HttpServerRequest.HttpServerRequest) {
		const auth = yield* current;
		const session = yield* Effect.tryPromise(() =>
			auth.api.getSession({ headers: new Headers(headers) }),
		);
		return session?.user.id ?? null;
	});

	return { current, findUserId };
});

export class BetterAuth extends Context.Service<
	BetterAuth,
	Effect.Success<typeof make>
>()("server/auth/BetterAuth") {
	static readonly layer = Layer.effect(BetterAuth, make);
}

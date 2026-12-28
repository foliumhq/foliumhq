import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { Config, Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Pool } from "pg";

export const openAuth = Effect.gen(function* () {
	const router = yield* HttpRouter.HttpRouter;
	const connectionString = yield* Config.NonEmptyString("DATABASE_URL");
	const baseURL = yield* Config.NonEmptyString("BETTER_AUTH_URL");
	const secret = yield* Config.NonEmptyString("BETTER_AUTH_SECRET");
	const invitation = yield* Config.NonEmptyString("FOLIUM_TOKEN");
	const database = yield* Effect.acquireRelease(
		Effect.sync(() => {
			const pool = new Pool({ connectionString });
			pool.on("error", (error) =>
				console.error("Postgres connection lost", error.message),
			);
			return pool;
		}),
		(pool) => Effect.promise(() => pool.end()),
	);
	const auth = betterAuth({
		database,
		baseURL,
		secret,
		emailAndPassword: { enabled: true },
	});
	yield* Effect.promise(async () => {
		const migration = await getMigrations(auth.options);
		await migration.runMigrations();
	});
	const origin = new URL(baseURL).origin;
	const handle = Effect.fnUntraced(function* (
		request: HttpServerRequest.HttpServerRequest,
	) {
		const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie);
		const response = yield* Effect.promise(() => auth.handler(web));
		return HttpServerResponse.fromWeb(response);
	});
	yield* router.add("POST", "/api/auth/sign-up/email", (request) =>
		request.headers["x-folium-invite"] === invitation
			? handle(request)
			: Effect.succeed(HttpServerResponse.empty({ status: 403 })),
	);
	yield* router.add("POST", "/api/auth/sign-in/email", handle);
	yield* router.add("POST", "/api/auth/sign-out", handle);
	yield* router.add("GET", "/api/auth/get-session", handle);

	return {
		origin,
		session: (request: HttpServerRequest.HttpServerRequest) =>
			Effect.promise(() =>
				auth.api.getSession({
					headers: new Headers(request.headers),
					query: { disableRefresh: true },
				}),
			),
	};
});

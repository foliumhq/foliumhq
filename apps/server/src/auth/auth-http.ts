import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { BetterAuth } from "./better-auth";

export const AuthHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const auth = yield* BetterAuth;
		yield* router.add("*", "/api/auth/*", (request) =>
			Effect.gen(function* () {
				const webRequest = yield* HttpServerRequest.toWeb(request);
				const response = yield* Effect.tryPromise(() =>
					auth.handler(webRequest),
				);
				return HttpServerResponse.fromWeb(response);
			}),
		);
	}),
);

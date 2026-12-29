import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { GitHubApp } from "../github/github-app";
import { BetterAuth } from "./better-auth";

export const AuthHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const betterAuth = yield* BetterAuth;
		const gitHubApp = yield* GitHubApp;

		const handle = Effect.fnUntraced(function* (
			request: HttpServerRequest.HttpServerRequest,
		) {
			const auth = yield* betterAuth.current;
			const webRequest = yield* HttpServerRequest.toWeb(request);
			const response = yield* Effect.tryPromise(() => auth.handler(webRequest));
			return HttpServerResponse.fromWeb(response);
		});

		yield* router.add("*", "/api/auth/*", handle);
		yield* router.add(
			"POST",
			"/api/auth/sign-in/social",
			Effect.fnUntraced(function* (request) {
				return (yield* gitHubApp.canCreate(null))
					? yield* HttpServerResponse.json({ url: "/api/github/setup" })
					: yield* handle(request);
			}),
		);
	}),
);

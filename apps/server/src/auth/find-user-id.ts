import { Effect } from "effect";
import type { HttpServerRequest } from "effect/http";
import { BetterAuth } from "./better-auth";

export const findUserId = Effect.fn("findUserId")(function* ({
	headers,
}: HttpServerRequest.HttpServerRequest) {
	const betterAuth = yield* BetterAuth;
	const auth = yield* betterAuth.current;
	const session = yield* Effect.tryPromise(() =>
		auth.api.getSession({ headers: new Headers(headers) }),
	);
	return session?.user.id ?? null;
});

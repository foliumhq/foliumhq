import { Auth, CurrentUser, Unauthorized } from "@foliumhq/api/auth";
import { Effect, Layer } from "effect";
import { ServerConfig } from "../config";
import { BetterAuth } from "./better-auth";

export const AuthLive = Layer.effect(
	Auth,
	Effect.gen(function* () {
		const betterAuth = yield* BetterAuth;
		const { publicUrl } = yield* ServerConfig;

		return Effect.fn("Auth")(function* (effect, { headers }) {
			const {
				origin = publicUrl.origin,
				cookie = "",
				authorization = "",
			} = headers;
			if (origin !== publicUrl.origin) return yield* new Unauthorized();

			const auth = yield* betterAuth.current;
			const session = yield* Effect.tryPromise(() =>
				auth.api.getSession({
					headers: new Headers({ cookie, authorization }),
				}),
			).pipe(Effect.orDie);
			if (session === null) return yield* new Unauthorized();

			return yield* Effect.provideService(effect, CurrentUser, {
				id: session.user.id,
				isAgent: session.session.isCli || /^bearer /i.test(authorization),
			});
		});
	}),
);

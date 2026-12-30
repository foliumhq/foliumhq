import { Config, Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { checkPermission, NewProxy } from "./check-permission";

const PermissionHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const secret = yield* Config.Redacted("RELAY_SECRET");
		yield* router.add(
			"POST",
			"/.well-known/folium-relay",
			HttpServerRequest.schemaBodyJson(NewProxy).pipe(
				Effect.flatMap((request) => checkPermission(secret, request)),
				Effect.orElseSucceed(() => false),
				Effect.map((isAllowed) =>
					HttpServerResponse.jsonUnsafe(
						isAllowed
							? { reject: false, unchange: true }
							: { reject: true, reject_reason: "Not your address" },
					),
				),
			),
		);
	}),
);

const RedirectHttp = HttpRouter.add("*", "/*", ({ headers, url }) =>
	Effect.succeed(
		HttpServerResponse.empty({
			status: 308,
			headers: { location: `https://${headers["host"] ?? ""}${url}` },
		}),
	),
);

export const RelayHttp = [PermissionHttp, RedirectHttp] as const;

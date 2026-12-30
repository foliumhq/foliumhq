import { Config, Effect, Schema } from "effect";
import {
	HttpClient,
	HttpClientResponse,
	HttpRouter,
	HttpServerRequest,
	HttpServerResponse,
} from "effect/http";
import packageJson from "../package.json" with { type: "json" };
import { checkPermission, NewProxy } from "./check-permission";
import { Traffic } from "./traffic";

const Session = Schema.Struct({
	op: Schema.Literals(["NewUserConn", "Ping"]),
	content: Schema.Struct({ user: Schema.Struct({ user: Schema.String }) }),
});

const Request = Schema.Union([
	Schema.Struct({ op: Schema.Literal("NewProxy"), ...NewProxy.fields }),
	Session,
]);

const reject = (reason: string) =>
	HttpServerResponse.jsonUnsafe({ reject: true, reject_reason: reason });

const PermissionHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const secret = yield* Config.Redacted("RELAY_SECRET");
		const { hasTrafficLeft } = yield* Traffic;
		yield* router.add(
			"POST",
			"/.well-known/folium-relay",
			Effect.gen(function* () {
				const request = yield* HttpServerRequest.schemaBodyJson(Request);
				const isAllowed =
					request.op !== "NewProxy" ||
					(yield* checkPermission(secret, request));
				if (!isAllowed) return reject("Not your address");
				if (!(yield* hasTrafficLeft(request.content.user.user))) {
					return reject("This server used all its traffic for the month");
				}
				return HttpServerResponse.jsonUnsafe({ reject: false, unchange: true });
			}).pipe(Effect.orElseSucceed(() => reject("Not your address"))),
		);
	}),
);

const HealthHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient;
		yield* router.add(
			"GET",
			"/.well-known/folium-relay",
			http.get("http://127.0.0.1:7500/healthz").pipe(
				Effect.flatMap(HttpClientResponse.filterStatusOk),
				Effect.as(
					HttpServerResponse.jsonUnsafe({ version: packageJson.version }),
				),
				Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 503 })),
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

export const RelayHttp = [PermissionHttp, HealthHttp, RedirectHttp] as const;

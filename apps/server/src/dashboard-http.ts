import { Effect, Option, Path, Schema } from "effect";
import {
	HttpEffect,
	HttpRouter,
	HttpServerResponse,
	HttpStaticServer,
} from "effect/http";
import { ServerConfig } from "./config";

const Pages = Schema.Struct({
	handler: Schema.declare(
		(input): input is (request: Request) => Promise<Response> =>
			typeof input === "function",
	),
});

const headers = {
	"x-content-type-options": "nosniff",
	"referrer-policy": "strict-origin-when-cross-origin",
	"x-frame-options": "DENY",
	"strict-transport-security": "max-age=31536000",
	"x-robots-tag": "noindex",
};

export const DashboardHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const { dashboardPath } = yield* ServerConfig;
		if (Option.isNone(dashboardPath)) return;
		const path = (yield* Path.Path).resolve(dashboardPath.value);
		const files = yield* HttpStaticServer.make({ root: `${path}/dist` });
		const { handler } = yield* Effect.tryPromise(
			() => import(`${path}/dist-server/index.js`),
		).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Pages)));
		yield* router.add(
			"GET",
			"/*",
			files.pipe(
				Effect.catch(() => HttpEffect.fromWebHandler(handler)),
				Effect.map(HttpServerResponse.setHeaders(headers)),
			),
		);
	}),
);

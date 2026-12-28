import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { ServerConfig } from "../config";
import { makeInstallScript } from "./install-script";

export const InstallHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const { apiUrl, daemonPath } = yield* ServerConfig;
		yield* router.add(
			"GET",
			"/install",
			HttpServerResponse.text(makeInstallScript(apiUrl.origin)),
		);
		yield* router.add(
			"GET",
			"/install/foliumd",
			HttpServerResponse.file(daemonPath),
		);
	}),
);

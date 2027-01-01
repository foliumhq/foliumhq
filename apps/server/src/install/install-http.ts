import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { DiscoveryConfig, ServerConfig } from "../config";
import { makeInstallScript } from "./install-script";

export const InstallHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const { apiUrl, daemonPath } = yield* ServerConfig;
		const discovery = yield* DiscoveryConfig;
		yield* router.add(
			"GET",
			"/install",
			HttpServerResponse.text(makeInstallScript(apiUrl.origin, discovery)),
		);
		yield* router.add(
			"GET",
			"/install/foliumd",
			HttpServerResponse.file(daemonPath),
		);
	}),
);

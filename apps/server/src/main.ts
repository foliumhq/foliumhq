import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Config, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { DeploymentRoutes } from "./deployment/routes";
import { Routes } from "./routes";

const Server = BunHttpServer.layerConfig({
	port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});

HttpRouter.serve(Layer.merge(Routes, DeploymentRoutes)).pipe(
	Layer.provide(Server),
	Layer.launch,
	BunRuntime.runMain,
);

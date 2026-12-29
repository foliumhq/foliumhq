import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Config, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { Database } from "./db/database";
import { Routes } from "./routes";

const Server = BunHttpServer.layerConfig({
	port: Config.Port("PORT").pipe(Config.withDefault(3000)),
	gracefulShutdownTimeout: Config.succeed("1 second" as const),
}).pipe(Layer.provide(Database));

HttpRouter.serve(Routes).pipe(
	Layer.provide(Server),
	Layer.launch,
	BunRuntime.runMain,
);

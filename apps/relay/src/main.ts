import { BunHttpServer, BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { ChildProcess } from "effect/process";
import { RelayHttp } from "./relay-http";

const Http = HttpRouter.serve(Layer.mergeAll(...RelayHttp)).pipe(
	Layer.provide(BunHttpServer.layer({ port: 80 })),
);

const runRelay = Effect.gen(function* () {
	const relay = yield* ChildProcess.make("frps", ["-c", "frps.json"], {
		stdout: "inherit",
		stderr: "inherit",
	});
	const code = yield* relay.exitCode;
	return yield* Effect.die(`The relay stopped with code ${code}`);
});

runRelay.pipe(
	Effect.scoped,
	Effect.provide([Http, BunServices.layer]),
	BunRuntime.runMain,
);

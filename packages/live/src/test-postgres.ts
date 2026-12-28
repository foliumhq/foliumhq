import { BunServices } from "@effect/platform-bun";
import { Effect, Schedule } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const docker = (...args: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const output = yield* spawner.string(ChildProcess.make("docker", args));
		return output.trim();
	}).pipe(Effect.provide(BunServices.layer));

export const makeTestPostgres = () => {
	const postgres = { container: "", url: "" };

	const start = Effect.gen(function* () {
		const container = yield* docker(
			"run",
			"-d",
			"--rm",
			"-e",
			"POSTGRES_PASSWORD=live",
			"-p",
			"127.0.0.1::5432",
			"postgres:18-alpine",
			"timeout",
			"600",
			"docker-entrypoint.sh",
			"postgres",
		);
		const address = yield* docker("port", container, "5432");
		postgres.container = container;
		postgres.url = `postgres://postgres:live@${address}/postgres`;
		yield* docker("exec", container, "pg_isready", "-h", "127.0.0.1").pipe(
			Effect.repeat({
				until: (output) => output.endsWith("accepting connections"),
				schedule: Schedule.spaced("200 millis"),
			}),
		);
	});
	const stop = Effect.suspend(() =>
		docker("stop", "-t", "1", postgres.container),
	);

	return { start, stop, getUrl: () => postgres.url };
};

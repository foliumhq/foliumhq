import * as boat from "@distilled.cloud/boat-dev/boat";
import { fromApiKey } from "@distilled.cloud/boat-dev/Credentials";
import {
	Context,
	Data,
	Effect,
	FileSystem,
	Layer,
	Option,
	Redacted,
	Schedule,
	Stream,
} from "effect";
import {
	HttpClient,
	HttpClientRequest,
	type HttpClientResponse,
} from "effect/http";
import { ServerConfig } from "../config";
import type { BuildPlan } from "../repos/app";
import { buildScript, IMAGE_PORT } from "./build-script";

export class BuildFailed extends Data.TaggedError("BuildFailed")<{
	readonly message: string;
}> {}

type Build<E, R> = {
	readonly repo: string;
	readonly sha: string;
	readonly tag: string;
	readonly plan: BuildPlan;
	readonly variables: Readonly<Record<string, string>>;
	readonly imagePath: string;
	readonly onOutput: (text: string) => Effect.Effect<void, E, R>;
};

const readyStates = ["ready", "idle", "running"];

const make = Effect.gen(function* () {
	const { boatApiKey } = yield* ServerConfig;
	const http = yield* HttpClient.HttpClient;
	const fs = yield* FileSystem.FileSystem;
	const apiKey = Option.getOrElse(boatApiKey, () => Redacted.make(""));
	const credentials = yield* Layer.build(fromApiKey({ apiKey }));
	const context = Context.add(credentials, HttpClient.HttpClient, http);

	const startMachine = Effect.acquireRelease(
		boat
			.createSandbox({
				noEnv: true,
				snapshots: false,
				ttlSeconds: 20 * 60,
				labels: { app: "folium-build" },
			})
			.pipe(
				Effect.map(({ sandbox }) => sandbox.id),
				Effect.retry({
					while: ({ _tag }) => _tag === "SandboxLimitReached",
					schedule: Schedule.spaced("5 seconds"),
				}),
			),
		(sandboxId) =>
			boat
				.deleteSandbox({ sandboxId, xAsciiConfirmDelete: sandboxId })
				.pipe(Effect.retry({ times: 3 }), Effect.ignore),
	).pipe(
		Effect.tap((sandboxId) =>
			boat.getSandbox({ sandboxId }).pipe(
				Effect.repeat({
					until: ({ sandbox }) => readyStates.includes(sandbox?.state ?? ""),
					schedule: Schedule.spaced("500 millis"),
				}),
				Effect.timeout("1 minute"),
			),
		),
	);

	const build = Effect.fn("Builder.build")(
		function* <E, R>({
			repo,
			sha,
			tag,
			plan,
			variables,
			imagePath,
			onOutput,
		}: Build<E, R>) {
			const sandboxId = yield* startMachine;
			const buildVariables: Record<string, string> = Object.fromEntries(
				Object.entries(variables)
					.filter(([name]) => /^[a-z_]\w*$/i.test(name))
					.map(([name, value]) => [`VARIABLE_${name}`, value]),
			);
			const started = yield* boat.executeSandboxCommand({
				sandboxId,
				command: buildScript,
				detached: true,
				env: {
					...buildVariables,
					REPO: repo,
					SHA: sha,
					TAG: tag,
					BUILD_COMMAND: plan.buildCommand ?? "",
					START_COMMAND: plan.startCommand ?? "",
					OUTPUT_DIRECTORY: plan.outputDirectory ?? "",
				},
			});
			if (!("processId" in started)) {
				return yield* Effect.die("Boat didn’t start the build");
			}

			let stdoutOffset = 0;
			let stderrOffset = 0;
			const { exitCode } = yield* Effect.gen(function* () {
				const status = yield* boat.getCommandStatus({
					sandboxId,
					processId: started.processId,
					stdoutOffset,
					stderrOffset,
				});
				stdoutOffset = status.stdoutNextOffset ?? stdoutOffset;
				stderrOffset = status.stderrNextOffset ?? stderrOffset;
				yield* onOutput(status.stdout + status.stderr);
				return status;
			}).pipe(
				Effect.repeat({
					until: ({ running, more }) => !running && more !== true,
					schedule: Schedule.spaced("1 second"),
				}),
			);
			if (exitCode !== 0) {
				return yield* new BuildFailed({
					message: "The build failed. The logs say why.",
				});
			}

			const hosted = yield* boat.hostPort({
				sandboxId,
				port: IMAGE_PORT,
				localhost: true,
			});
			const token = new URL(hosted.url ?? "").searchParams.get("_token") ?? "";
			const download = <A, E>(
				path: string,
				read: (
					response: HttpClientResponse.HttpClientResponse,
				) => Effect.Effect<A, E>,
			) =>
				HttpClientRequest.get(new URL(path, hosted.url)).pipe(
					HttpClientRequest.setHeader("cookie", `_port_auth=${token}`),
					http.execute,
					Effect.filterOrFail(({ status }) => status === 200),
					Effect.flatMap(read),
					Effect.retry({ times: 5, schedule: Schedule.spaced("1 second") }),
					Effect.mapError(
						() =>
							new BuildFailed({ message: "Couldn’t fetch the built image" }),
					),
				);
			yield* download("/image.tar", ({ stream }) =>
				Stream.run(stream, fs.sink(imagePath)),
			);
			const exposed = yield* download("/ports", ({ text }) => text);
			const ports = exposed
				.split("\n")
				.filter((port) => port.endsWith("/tcp"))
				.map((port) => Number.parseInt(port, 10));
			return ports.length === 0 ? null : Math.min(...ports);
		},
		Effect.scoped,
		Effect.timeoutOrElse({
			duration: "15 minutes",
			orElse: () =>
				new BuildFailed({ message: "The build took over 15 minutes" }),
		}),
		Effect.provideContext(context),
	);

	return { build };
});

export class Builder extends Context.Service<
	Builder,
	Effect.Success<typeof make>
>()("server/builds/Builder") {
	static readonly layer = Layer.effect(Builder, make);
}

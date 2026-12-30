import * as boat from "@distilled.cloud/boat-dev/boat";
import { fromApiKey } from "@distilled.cloud/boat-dev/Credentials";
import {
	Cause,
	Clock,
	Context,
	Data,
	Duration,
	Effect,
	Exit,
	FileSystem,
	Layer,
	Option,
	Predicate,
	Redacted,
	Schedule,
	Schema,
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

class MachineLost extends Data.TaggedError("MachineLost")<{
	readonly message: string;
}> {}

export const isMachineLost = Predicate.isTagged("MachineLost");

export const RunningBuild = Schema.Struct({
	sandboxId: Schema.String,
	processId: Schema.Int,
	startedAt: Schema.Finite,
});
type RunningBuild = typeof RunningBuild.Type;

export type Offsets = {
	readonly stdoutOffset: number;
	readonly stderrOffset: number;
};

type Build = {
	readonly deploymentId: string;
	readonly repo: string;
	readonly sha: string;
	readonly cloneToken: Option.Option<Redacted.Redacted>;
	readonly tag: string;
	readonly plan: BuildPlan;
	readonly startCommand: string | null;
	readonly variables: Readonly<Record<string, string>>;
	readonly idleMachine: string | undefined;
	readonly deleteIdle: Effect.Effect<void>;
};

type Finish<E, R> = RunningBuild & {
	readonly offsets: Offsets;
	readonly imagePath: string;
	readonly onOutput: (
		text: string,
		offsets: Offsets,
	) => Effect.Effect<void, E, R>;
};

const TIME_LIMIT = Duration.minutes(15);
const MACHINE_LIFETIME = Duration.hours(1);

const tookTooLong = () =>
	new BuildFailed({ message: "The build took over 15 minutes" });

const logDuration =
	(step: string) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>) =>
		Effect.timed(effect).pipe(
			Effect.tap(([duration]) =>
				Effect.log(`${step} in ${Math.round(Duration.toSeconds(duration))}s`),
			),
			Effect.map(([, result]) => result),
		);

const readyStates = ["ready", "idle", "running"];

const make = Effect.gen(function* () {
	const { boatApiKey } = yield* ServerConfig;
	const http = yield* HttpClient.HttpClient;
	const fs = yield* FileSystem.FileSystem;
	const apiKey = Option.getOrElse(boatApiKey, () => Redacted.make(""));
	const credentials = yield* Layer.build(fromApiKey({ apiKey }));
	const context = Context.add(credentials, HttpClient.HttpClient, http);

	const deleteMachine = (sandboxId: string) =>
		boat
			.deleteSandbox({ sandboxId, xAsciiConfirmDelete: sandboxId })
			.pipe(Effect.retry({ times: 3 }), Effect.ignore);

	const isUsable = Effect.fnUntraced(
		function* (sandboxId: string) {
			const { sandbox } = yield* boat.getSandbox({ sandboxId });
			const now = yield* Clock.currentTimeMillis;
			const left = Date.parse(sandbox?.archiveAfter ?? "") - now;
			return (
				readyStates.includes(sandbox?.state ?? "") &&
				left > Duration.toMillis(TIME_LIMIT) * 1.5
			);
		},
		Effect.orElseSucceed(() => false),
	);

	const createMachine = Effect.fnUntraced(function* ({
		deploymentId,
		deleteIdle,
	}: Build) {
		const { sandboxes: leftovers } = yield* boat.listSandboxes({
			label: [`deployment=${deploymentId}`],
		});
		yield* Effect.forEach(leftovers, ({ id }) => deleteMachine(id));

		const { sandbox } = yield* boat
			.createSandbox({
				noEnv: true,
				snapshots: false,
				ttlSeconds: Duration.toSeconds(MACHINE_LIFETIME),
				labels: { app: "folium-build", deployment: deploymentId },
			})
			.pipe(
				Effect.tapErrorTag("SandboxLimitReached", () => deleteIdle),
				Effect.retry({
					while: ({ _tag }) => _tag === "SandboxLimitReached",
					schedule: Schedule.spaced("5 seconds"),
				}),
			);
		return sandbox.id;
	});

	const findMachine = Effect.fnUntraced(function* (build: Build) {
		const { idleMachine } = build;
		if (idleMachine !== undefined) {
			if (yield* isUsable(idleMachine)) return idleMachine;
			yield* deleteMachine(idleMachine);
		}
		return yield* createMachine(build);
	});

	const startScript = Effect.fnUntraced(function* (
		sandboxId: string,
		{ repo, sha, cloneToken, tag, plan, startCommand, variables }: Build,
	) {
		yield* boat.getSandbox({ sandboxId }).pipe(
			Effect.repeat({
				until: ({ sandbox }) => readyStates.includes(sandbox?.state ?? ""),
				schedule: Schedule.spaced("500 millis"),
			}),
			Effect.timeout("1 minute"),
			logDuration("Build machine ready"),
		);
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
				CLONE_TOKEN: Option.match(cloneToken, {
					onNone: () => "",
					onSome: Redacted.value,
				}),
				TAG: tag,
				BUILD_COMMAND: plan.buildCommand ?? "",
				START_COMMAND: plan.startCommand ?? "",
				OUTPUT_DIRECTORY: plan.outputDirectory ?? "",
				CUSTOM_START_COMMAND: startCommand ?? "",
			},
		});
		if (!("processId" in started)) {
			return yield* Effect.die("Boat didn’t start the build");
		}
		const startedAt = yield* Clock.currentTimeMillis;
		return { sandboxId, processId: started.processId, startedAt };
	});

	const start = Effect.fn("Builder.start")(function* (build: Build) {
		const sandboxId = yield* findMachine(build).pipe(
			Effect.timeoutOrElse({ duration: TIME_LIMIT, orElse: tookTooLong }),
		);
		return yield* startScript(sandboxId, build).pipe(
			Effect.timeout("2 minutes"),
			Effect.onError((cause) =>
				Cause.hasInterrupts(cause) ? Effect.void : deleteMachine(sandboxId),
			),
		);
	}, Effect.provideContext(context));

	const download = Effect.fnUntraced(function* <E, R>({
		sandboxId,
		processId,
		offsets,
		imagePath,
		onOutput,
	}: Finish<E, R>) {
		let { stdoutOffset, stderrOffset } = offsets;
		const { exitCode } = yield* Effect.gen(function* () {
			const status = yield* boat
				.getCommandStatus({
					sandboxId,
					processId,
					stdoutOffset,
					stderrOffset,
				})
				.pipe(
					Effect.catchTag(["NotFound", "SandboxNotRunning"], () =>
						Effect.fail(
							new MachineLost({ message: "The build machine stopped" }),
						),
					),
				);
			stdoutOffset = status.stdoutNextOffset ?? stdoutOffset;
			stderrOffset = status.stderrNextOffset ?? stderrOffset;
			yield* onOutput(status.stdout + status.stderr, {
				stdoutOffset,
				stderrOffset,
			});
			return status;
		}).pipe(
			Effect.repeat({
				until: ({ running, more }) => !running && more !== true,
				schedule: Schedule.spaced("1 second"),
			}),
			logDuration("Image built"),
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
		const get = <A, E>(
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
					() => new BuildFailed({ message: "Couldn’t fetch the built image" }),
				),
			);
		yield* get("/image.tar", ({ stream }) =>
			Stream.run(stream, fs.sink(imagePath)),
		).pipe(logDuration("Image downloaded"));
		const exposed = yield* get("/ports", ({ text }) => text);
		const ports = exposed
			.split("\n")
			.filter((port) => port.endsWith("/tcp"))
			.map((port) => Number.parseInt(port, 10));
		return ports.length === 0 ? null : Math.min(...ports);
	}, Effect.provideContext(context));

	const finish = Effect.fn("Builder.finish")(function* <E, R>(
		build: Finish<E, R>,
	) {
		const now = yield* Clock.currentTimeMillis;
		const left = Duration.subtract(
			TIME_LIMIT,
			Duration.millis(now - build.startedAt),
		);
		return yield* download(build).pipe(
			Effect.timeoutOrElse({
				duration: Duration.max(left, Duration.minutes(1)),
				orElse: tookTooLong,
			}),
			Effect.onExit((exit) =>
				Exit.isSuccess(exit) || Exit.hasInterrupts(exit)
					? Effect.void
					: Effect.provideContext(deleteMachine(build.sandboxId), context),
			),
		);
	});

	return {
		start,
		finish,
		deleteMachine: (sandboxId: string) =>
			Effect.provideContext(deleteMachine(sandboxId), context),
	};
});

export class Builder extends Context.Service<
	Builder,
	Effect.Success<typeof make>
>()("server/builds/Builder") {
	static readonly layer = Layer.effect(Builder, make);
}

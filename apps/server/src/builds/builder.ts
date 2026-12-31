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
import { saveCacheScript } from "./save-cache-script";
import { uploadImageScript } from "./upload-image-script";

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
	readonly savesCache: boolean;
	readonly cacheDownloads: Effect.Effect<string>;
};

type Finish<E, R> = RunningBuild & {
	readonly offsets: Offsets;
	readonly imagePath: string;
	readonly imageUpload: Effect.Effect<
		Option.Option<Record<string, string>>,
		Cause.UnknownError | Schema.SchemaError
	>;
	readonly savesCache: boolean;
	readonly onOutput: (
		text: string,
		offsets: Offsets,
	) => Effect.Effect<void, E, R>;
};

const TIME_LIMIT = Duration.minutes(15);
const SLOW_BUILD_IN_MS = 90_000;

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

	const createMachine = Effect.fnUntraced(function* (deploymentId: string) {
		const { sandboxes: leftovers } = yield* boat.listSandboxes({
			label: [`deployment=${deploymentId}`],
		});
		yield* Effect.forEach(leftovers, ({ id }) => deleteMachine(id));

		const { sandbox } = yield* boat
			.createSandbox({
				noEnv: true,
				snapshots: false,
				ttlSeconds: 30 * 60,
				labels: { app: "folium-build", deployment: deploymentId },
			})
			.pipe(
				Effect.retry({
					while: ({ _tag }) => _tag === "SandboxLimitReached",
					schedule: Schedule.spaced("5 seconds"),
				}),
			);
		return sandbox.id;
	});

	const run = Effect.fnUntraced(function* (
		sandboxId: string,
		command: string,
		env: Record<string, string>,
	) {
		const started = yield* boat.executeSandboxCommand({
			sandboxId,
			command,
			detached: true,
			env,
		});
		if (!("processId" in started)) {
			return yield* Effect.die("Boat didn’t start the command");
		}
		return started.processId;
	});

	const startScript = Effect.fnUntraced(function* (
		sandboxId: string,
		{
			repo,
			sha,
			cloneToken,
			tag,
			plan,
			startCommand,
			variables,
			savesCache,
			cacheDownloads,
		}: Build,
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
		const processId = yield* run(sandboxId, buildScript, {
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
			DIRECTORY: plan.directory ?? "",
			PACKAGES: plan.packages?.join(" ") ?? "",
			CUSTOM_START_COMMAND: startCommand ?? "",
			SAVES_CACHE: savesCache ? "1" : "",
			CACHE_DOWNLOADS: yield* cacheDownloads,
		});
		const startedAt = yield* Clock.currentTimeMillis;
		return { sandboxId, processId, startedAt };
	});

	const start = Effect.fn("Builder.start")(function* (build: Build) {
		const sandboxId = yield* createMachine(build.deploymentId).pipe(
			Effect.timeoutOrElse({ duration: TIME_LIMIT, orElse: tookTooLong }),
		);
		return yield* startScript(sandboxId, build).pipe(
			Effect.timeout("2 minutes"),
			Effect.onError((cause) =>
				Cause.hasInterrupts(cause) ? Effect.void : deleteMachine(sandboxId),
			),
		);
	}, Effect.provideContext(context));

	const waitForExit = (sandboxId: string, processId: number) =>
		boat.getCommandStatus({ sandboxId, processId }).pipe(
			Effect.repeat({
				until: ({ running }) => !running,
				schedule: Schedule.spaced("1 second"),
			}),
			Effect.timeout("5 minutes"),
		);

	const upload = Effect.fnUntraced(function* (
		sandboxId: string,
		links: Record<string, string>,
	) {
		const processId = yield* run(sandboxId, uploadImageScript, links);
		const { exitCode } = yield* waitForExit(sandboxId, processId);
		if (exitCode !== 0) {
			return yield* new BuildFailed({
				message: `Uploading exited with code ${exitCode}`,
			});
		}
	});

	const receive = Effect.fnUntraced(function* (
		sandboxId: string,
		{
			imagePath,
			imageUpload,
		}: Pick<Finish<never, never>, "imagePath" | "imageUpload">,
	) {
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
		const isUploaded = yield* imageUpload.pipe(
			Effect.timeout("30 seconds"),
			Effect.flatMap(
				Option.match({
					onNone: () => Effect.succeed(false),
					onSome: (links) =>
						upload(sandboxId, links).pipe(
							logDuration("Image uploaded"),
							Effect.as(true),
						),
				}),
			),
			Effect.catch(({ message }) =>
				Effect.logWarning("Couldn’t upload the image", message).pipe(
					Effect.as(false),
				),
			),
		);
		if (!isUploaded) {
			yield* get("/image.tar", ({ stream }) =>
				Stream.run(stream, fs.sink(imagePath)),
			).pipe(logDuration("Image downloaded"));
		}
		const exposed = yield* get("/ports", ({ text }) => text);
		return exposed
			.split("\n")
			.filter((port) => port.endsWith("/tcp"))
			.map((port) => Number.parseInt(port, 10));
	});

	const download = Effect.fnUntraced(function* <E, R>({
		sandboxId,
		processId,
		startedAt,
		offsets,
		imagePath,
		imageUpload,
		savesCache,
		onOutput,
	}: Finish<E, R>) {
		let { stdoutOffset, stderrOffset } = offsets;
		let reason: string | undefined;
		const now = yield* Clock.currentTimeMillis;
		const left = Duration.subtract(
			TIME_LIMIT,
			Duration.millis(now - startedAt),
		);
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
			reason =
				[...status.stdout.matchAll(/^Failed: (.+)$/gm)]
					.at(-1)?.[1]
					?.slice(0, 300) ?? reason;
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
			Effect.timeoutOrElse({
				duration: Duration.max(left, Duration.minutes(1)),
				orElse: tookTooLong,
			}),
			logDuration("Image built"),
		);
		if (exitCode !== 0) {
			return yield* new BuildFailed({
				message:
					exitCode === null
						? "The build stopped unexpectedly"
						: (reason ?? `Build exited with code ${exitCode}`),
			});
		}

		const builtAt = yield* Clock.currentTimeMillis;
		const ports = yield* receive(sandboxId, { imagePath, imageUpload }).pipe(
			Effect.timeoutOrElse({
				duration: "10 minutes",
				orElse: () =>
					new BuildFailed({
						message: "Fetching the built image took over 10 minutes",
					}),
			}),
		);
		return {
			port: ports.length === 0 ? null : Math.min(...ports),
			savesCache: savesCache && builtAt - startedAt > SLOW_BUILD_IN_MS,
		};
	}, Effect.provideContext(context));

	const finish = Effect.fn("Builder.finish")(function* <E, R>(
		build: Finish<E, R>,
	) {
		return yield* download(build).pipe(
			Effect.onExit((exit) =>
				Exit.hasInterrupts(exit) ||
				(Exit.isSuccess(exit) && exit.value.savesCache)
					? Effect.void
					: Effect.provideContext(deleteMachine(build.sandboxId), context),
			),
		);
	});

	const startSaving = Effect.fn("Builder.startSaving")(
		(sandboxId: string, uploads: string) =>
			run(sandboxId, saveCacheScript, { CACHE_UPLOADS: uploads }).pipe(
				Effect.onError((cause) =>
					Cause.hasInterrupts(cause) ? Effect.void : deleteMachine(sandboxId),
				),
			),
		Effect.provideContext(context),
	);

	const finishSaving = Effect.fn("Builder.finishSaving")(function* ({
		sandboxId,
		processId,
	}: Omit<RunningBuild, "startedAt">) {
		const { exitCode } = yield* waitForExit(sandboxId, processId).pipe(
			Effect.onExit((exit) =>
				Exit.hasInterrupts(exit) ? Effect.void : deleteMachine(sandboxId),
			),
		);
		if (exitCode !== 0) {
			return yield* new BuildFailed({
				message: `Saving exited with code ${exitCode}`,
			});
		}
	}, Effect.provideContext(context));

	return {
		start,
		finish,
		startSaving,
		finishSaving,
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

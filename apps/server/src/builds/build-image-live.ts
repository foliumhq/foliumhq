import { Commit } from "@foliumhq/api/deployment";
import * as Action from "@foliumhq/live/action";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, FileSystem } from "effect";
import { Activity } from "effect/workflow";
import { ServerConfig } from "../config";
import { deploymentLogs, deployments, buildOffsets } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { endPhase } from "../deployments/phase";
import { placeDeployments } from "../deployments/place-deployments";
import { repeatEvery } from "../repeat-every";
import { GitHub } from "../repos/github";
import { buildImage } from "./build-image";
import {
	Builder,
	BuildFailed,
	isMachineLost,
	type Offsets,
	RunningBuild,
} from "./builder";
import { getImagePath, getImageTag } from "./get-image";

const findBuilding = Effect.fn("findBuilding")(function* (id: string) {
	const db = yield* Writer;
	return yield* db
		.select()
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(and(eq(deployments.id, id), eq(deployments.status, "running")));
});

const findOffsets = Effect.fn("findOffsets")(function* (
	deploymentId: string,
	sandboxId: string,
) {
	const db = yield* Reader;
	const [offsets = { stdoutOffset: 0, stderrOffset: 0 }] = yield* db
		.select()
		.from(buildOffsets)
		.where(
			and(
				eq(buildOffsets.deploymentId, deploymentId),
				eq(buildOffsets.sandboxId, sandboxId),
			),
		);
	return offsets;
});

const saveOutput = Effect.fn("saveOutput")(function* (
	deploymentId: string,
	sandboxId: string,
	output: string,
	offsets: Offsets,
) {
	const db = yield* Writer;
	const building = yield* findBuilding(deploymentId);
	if (building.length === 0) {
		return yield* new BuildFailed({ message: "Cancelled" });
	}
	const lines = output.split("\n").filter((line) => line.trim() !== "");
	if (lines.length === 0) return;
	yield* db.insert(deploymentLogs).values(
		lines.map((text) => ({
			deploymentId,
			phase: "build" as const,
			text: text.slice(0, 2_000),
		})),
	);
	const saved = { sandboxId, ...offsets };
	yield* db
		.insert(buildOffsets)
		.values({ deploymentId, ...saved })
		.onConflictDoUpdate({ target: buildOffsets.deploymentId, set: saved });
});

export const BuildImageLive = buildImage.toLayer({
	run: Effect.fn("BuildImage")(function* ({
		deploymentId,
		repo,
		branch,
		commit: known,
		plan,
	}) {
		const live = yield* Live;
		const gitHub = yield* GitHub;
		const builder = yield* Builder;
		const fs = yield* FileSystem.FileSystem;
		const { imagesPath } = yield* ServerConfig;

		const commit = yield* Action.step("ReadCommit", {
			success: Commit,
			run:
				known === null ? gitHub.readHead(repo, branch) : Effect.succeed(known),
		});
		yield* live.mutation(
			Effect.gen(function* () {
				const db = yield* Writer;
				yield* db
					.update(deployments)
					.set({ commit })
					.where(eq(deployments.id, deploymentId));
			}),
		);
		yield* fs.makeDirectory(imagesPath, { recursive: true });

		const port = yield* Effect.gen(function* () {
			const build = yield* Action.step("StartBuild", {
				success: RunningBuild,
				run: builder.start({
					deploymentId,
					repo,
					sha: commit.sha,
					plan,
					tag: getImageTag(deploymentId),
				}),
			});
			const { sandboxId } = build;
			return yield* builder.finish({
				...build,
				offsets: yield* live.read(findOffsets(deploymentId, sandboxId)),
				imagePath: getImagePath(imagesPath, deploymentId),
				onOutput: (output, offsets) =>
					live.mutation(saveOutput(deploymentId, sandboxId, output, offsets)),
			});
		}).pipe(Activity.retry({ times: 1, while: isMachineLost }));
		return { port };
	}),
	onSuccess: Effect.fn("BuildImage.onSuccess")(function* (
		{ deploymentId },
		{ port },
	) {
		const db = yield* Writer;
		for (const building of yield* findBuilding(deploymentId)) {
			yield* db
				.update(deployments)
				.set({
					image: getImageTag(deploymentId),
					port,
					build: yield* endPhase(building.deployments.build, "done"),
				})
				.where(eq(deployments.id, deploymentId));
			yield* placeDeployments(building.projects.organizationId);
		}
	}),
	onFailure: Effect.fn("BuildImage.onFailure")(function* (
		{ deploymentId },
		{ message },
	) {
		const db = yield* Writer;
		for (const building of yield* findBuilding(deploymentId)) {
			yield* db
				.update(deployments)
				.set({
					status: "failed",
					error: message,
					build: yield* endPhase(building.deployments.build, "failed"),
				})
				.where(eq(deployments.id, deploymentId));
		}
	}),
});

const findRunningIds = Effect.fn("findRunningIds")(function* (
	ids: ReadonlyArray<string>,
) {
	const db = yield* Reader;
	const rows = yield* db
		.select({ id: deployments.id })
		.from(deployments)
		.where(
			and(inArray(deployments.id, [...ids]), eq(deployments.status, "running")),
		);
	return rows.map(({ id }) => id);
});

export const ImageCleanup = repeatEvery(
	"1 minute",
	"ImageCleanup",
	Effect.gen(function* () {
		const live = yield* Live;
		const fs = yield* FileSystem.FileSystem;
		const { imagesPath } = yield* ServerConfig;
		if (!(yield* fs.exists(imagesPath))) return;
		const files = yield* fs.readDirectory(imagesPath);
		const ids = files.map((file) => file.replace(/\.tar$/, ""));
		if (ids.length === 0) return;
		const running = yield* live.read(findRunningIds(ids));
		yield* Effect.forEach(
			ids.filter((id) => !running.includes(id)),
			(id) => fs.remove(getImagePath(imagesPath, id)),
		);
	}),
);

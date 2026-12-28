import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, FileSystem, Layer, Schedule } from "effect";
import { ServerConfig } from "../config";
import { deploymentLogs, deployments } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { endPhase } from "../deployments/phase";
import { placeDeployments } from "../deployments/place-deployments";
import { GitHub } from "../repos/github";
import { buildImage } from "./build-image";
import { Builder, BuildFailed } from "./builder";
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

const saveOutput = Effect.fn("saveOutput")(function* (
	deploymentId: string,
	output: string,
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

		const commit = known ?? (yield* gitHub.readHead(repo, branch));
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
		const port = yield* builder.build({
			repo,
			sha: commit.sha,
			plan,
			tag: getImageTag(deploymentId),
			imagePath: getImagePath(imagesPath, deploymentId),
			onOutput: (output) => live.mutation(saveOutput(deploymentId, output)),
		});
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

export const ImageCleanup = Layer.effectDiscard(
	Effect.gen(function* () {
		const live = yield* Live;
		const fs = yield* FileSystem.FileSystem;
		const { imagesPath } = yield* ServerConfig;

		yield* Effect.gen(function* () {
			if (!(yield* fs.exists(imagesPath))) return;
			const files = yield* fs.readDirectory(imagesPath);
			const ids = files.map((file) => file.replace(/\.tar$/, ""));
			if (ids.length === 0) return;
			const running = yield* live.read(findRunningIds(ids));
			yield* Effect.forEach(
				ids.filter((id) => !running.includes(id)),
				(id) => fs.remove(getImagePath(imagesPath, id)),
			);
		}).pipe(
			Effect.tapCause((cause) =>
				Effect.logWarning("Couldn’t clean up old images", cause),
			),
			Effect.ignoreCause,
			Effect.repeat(Schedule.spaced("1 minute")),
			Effect.forkScoped,
		);
	}),
);

import { CurrentUser } from "@foliumhq/api/auth";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect, FileSystem } from "effect";
import { ServerConfig } from "../config";
import { deploymentLogs, deployments } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { endPhase } from "../deployments/phase";
import { placeDeployments } from "../deployments/place-deployments";
import { repeatEvery } from "../repeat-every";
import { checkCanBuild } from "../repos/check-can-build";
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
		repo: savedRepo,
		branch,
		commit: known,
		plan,
		repoId: savedRepoId = null,
		userId = null,
		startCommand = null,
	}) {
		const live = yield* Live;
		const gitHub = yield* GitHub;
		const builder = yield* Builder;
		const fs = yield* FileSystem.FileSystem;
		const { imagesPath } = yield* ServerConfig;

		if (userId !== null) {
			yield* live
				.read(checkCanBuild())
				.pipe(Effect.provideService(CurrentUser, { id: userId }));
		}
		const { repo, repoId, deploysOnPush, cloneToken, ...head } =
			yield* gitHub.readHead({
				repo: savedRepo,
				repoId: savedRepoId,
				userId,
				branch,
			});
		const commit = known ?? head.commit;
		yield* live.mutation(
			Effect.gen(function* () {
				const db = yield* Writer;
				const updated = yield* db
					.update(deployments)
					.set({ commit })
					.where(eq(deployments.id, deploymentId))
					.returning({ serviceId: deployments.serviceId });
				for (const { serviceId } of updated) {
					yield* db
						.update(services)
						.set({
							repoId,
							deploysOnPush,
							userId,
							source: sql`jsonb_set(${services.source}, '{repo}', to_jsonb(${repo}::text))`,
						})
						.where(eq(services.id, serviceId));
				}
			}),
		);
		yield* fs.makeDirectory(imagesPath, { recursive: true });
		const port = yield* builder.build({
			repo,
			sha: commit.sha,
			cloneToken,
			plan,
			startCommand,
			tag: getImageTag(deploymentId),
			imagePath: getImagePath(imagesPath, deploymentId),
			onOutput: (output) => live.mutation(saveOutput(deploymentId, output)),
		});
		return { port };
	}, Effect.scoped),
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

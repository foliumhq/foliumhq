import * as Action from "@foliumhq/live/action";
import { Live, Reader } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect, Schedule, Schema } from "effect";
import { deployments } from "../db/deploy-tables";
import { BuildCache } from "./build-cache";
import { Builder } from "./builder";

export const saveCache = Action.make("SaveCache", {
	payload: {
		deploymentId: Schema.String,
		serviceId: Schema.NullOr(Schema.String),
		sandboxId: Schema.String,
	},
});

const findDeployment = Effect.fn("findDeployment")(function* (id: string) {
	const db = yield* Reader;
	const [deployment] = yield* db
		.select()
		.from(deployments)
		.where(eq(deployments.id, id));
	return deployment;
});

export const SaveCacheLive = saveCache.toLayer({
	run: Effect.fn("SaveCache")(function* ({
		deploymentId,
		serviceId,
		sandboxId,
	}) {
		const live = yield* Live;
		const builder = yield* Builder;
		const buildCache = yield* BuildCache;
		if (serviceId === null) return yield* builder.deleteMachine(sandboxId);

		const save = Effect.gen(function* () {
			const deployment = yield* live.read(findDeployment(deploymentId));
			if (deployment === undefined || deployment.commit === null) {
				return yield* builder.deleteMachine(sandboxId);
			}
			const { commit, variables } = deployment;
			const processId = yield* Action.step("StartSaving", {
				success: Schema.Int,
				run: Effect.suspend(() =>
					builder.startSaving(
						sandboxId,
						buildCache.getUploads(serviceId, deploymentId),
					),
				),
			});
			yield* builder.finishSaving({ sandboxId, processId });
			yield* buildCache.publish(
				{ serviceId, ...commit, variables: variables ?? {} },
				deploymentId,
			);
			yield* Effect.log("Cache saved");
		});
		yield* save.pipe(
			Effect.catch((error) =>
				Effect.logWarning("Couldn’t save the cache", error.message),
			),
			Effect.annotateLogs({ deploymentId }),
		);
		if ((yield* live.read(findDeployment(deploymentId))) === undefined) {
			yield* buildCache.remove(serviceId).pipe(
				Effect.retry({
					times: 5,
					schedule: Schedule.exponential("1 second"),
				}),
			);
		}
	}),
	onFailure: ({ deploymentId }, { message }) =>
		Effect.logWarning(`Couldn’t save the cache of ${deploymentId}`, message),
});

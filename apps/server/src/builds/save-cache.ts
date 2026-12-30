import * as Action from "@foliumhq/live/action";
import { Effect, Schema } from "effect";
import { Builder } from "./builder";

export const saveCache = Action.make("SaveCache", {
	payload: { deploymentId: Schema.String, sandboxId: Schema.String },
});

export const SaveCacheLive = saveCache.toLayer({
	run: Effect.fn("SaveCache")(function* ({ deploymentId, sandboxId }) {
		const builder = yield* Builder;
		yield* Action.step("StartSaving", {
			success: Schema.Int,
			run: builder.startSaving(sandboxId),
		}).pipe(
			Effect.flatMap((processId) =>
				builder.finishSaving({ sandboxId, processId }),
			),
			Effect.annotateLogs({ deploymentId }),
		);
	}),
	onFailure: () => Effect.void,
});

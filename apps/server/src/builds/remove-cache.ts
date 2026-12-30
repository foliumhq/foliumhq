import * as Action from "@foliumhq/live/action";
import { Effect, Schedule, Schema } from "effect";
import { BuildCache } from "./build-cache";

export const removeCache = Action.make("RemoveCache", {
	payload: { serviceId: Schema.String },
});

export const RemoveCacheLive = removeCache.toLayer({
	run: Effect.fn("RemoveCache")(function* ({ serviceId }) {
		const buildCache = yield* BuildCache;
		yield* buildCache
			.remove(serviceId)
			.pipe(
				Effect.retry({ times: 5, schedule: Schedule.exponential("1 second") }),
			);
	}),
	onFailure: ({ serviceId }, { message }) =>
		Effect.logWarning(`Couldn’t remove the cache of ${serviceId}`, message),
});

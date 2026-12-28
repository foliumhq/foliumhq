import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { Rollout } from "#domain/deployments/rollout";
import { Deployments } from "../services/deployments";

export class WatchRollout extends Query.StreamService<WatchRollout>()(
	"deployments/WatchRollout",
	{
		args: { projectId: Schema.String },
		success: Schema.NullOr(Rollout),
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			return ({ projectId }) => deployments.watch(projectId);
		}),
	);
}

import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { Deployments } from "../services/deployments";

export class StopRollout extends Command.Service<StopRollout>()(
	"deployments/StopRollout",
	{ args: { projectId: Schema.String } },
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			return ({ projectId }) => deployments.stop(projectId);
		}),
	);
}

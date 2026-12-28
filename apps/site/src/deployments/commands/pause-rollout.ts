import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { Deployments } from "../services/deployments";

export class PauseRollout extends Command.Service<PauseRollout>()(
	"deployments/PauseRollout",
	{ args: { projectId: Schema.String } },
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			return ({ projectId }) => deployments.pause(projectId);
		}),
	);
}

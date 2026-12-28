import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { Deployments } from "../services/deployments";

export class ResumeRollout extends Command.Service<ResumeRollout>()(
	"deployments/ResumeRollout",
	{ args: { projectId: Schema.String } },
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			return ({ projectId }) => deployments.resume(projectId);
		}),
	);
}

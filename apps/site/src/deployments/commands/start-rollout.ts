import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { ProjectNotFound } from "#domain/projects/project";
import { Deployments } from "../services/deployments";

export class StartRollout extends Command.Service<StartRollout>()(
	"deployments/StartRollout",
	{ args: { projectId: Schema.String }, error: ProjectNotFound },
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			return ({ projectId }) => deployments.start(projectId);
		}),
	);
}

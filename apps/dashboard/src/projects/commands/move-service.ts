import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import {
	CanvasPosition,
	ProjectNotFound,
	withServicePosition,
} from "#domain/projects/project";
import { GetProject } from "../queries/get-project";
import { Projects } from "../services/projects";

export class MoveService extends Command.Service<MoveService>()(
	"projects/MoveService",
	{
		args: {
			projectId: Schema.String,
			serviceId: Schema.String,
			position: CanvasPosition,
		},
		error: ProjectNotFound,
		mode: "queue",
		group: ["projectId"],
		invalidates: ({ projectId }) => [GetProject.entry({ id: projectId })],
		optimistic: ({ projectId, serviceId, position }) => [
			GetProject.patch({ id: projectId }, (project) =>
				withServicePosition(project, serviceId, position),
			),
		],
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const projects = yield* Projects;
			return (input) => projects.moveService(input);
		}),
	);
}

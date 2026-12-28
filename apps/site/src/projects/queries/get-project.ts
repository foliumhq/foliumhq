import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import {
	Project,
	ProjectNotFound,
	ProjectsTag,
} from "#domain/projects/project";
import { Projects } from "../services/projects";

export class GetProject extends Query.Service<GetProject>()(
	"projects/GetProject",
	{
		args: { id: Schema.String },
		success: Project,
		error: ProjectNotFound,
		staleTime: "30 seconds",
		tags: [ProjectsTag],
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const projects = yield* Projects;
			return ({ id }) => projects.get(id);
		}),
	);
}

import { Context, Effect, Layer, Ref } from "effect";
import {
	type CanvasPosition,
	type Project,
	ProjectNotFound,
	withServicePosition,
} from "#domain/projects/project";

export type MoveServiceInput = {
	projectId: string;
	serviceId: string;
	position: CanvasPosition;
};

export class Projects extends Context.Service<
	Projects,
	{
		get(id: string): Effect.Effect<Project, ProjectNotFound>;
		moveService(input: MoveServiceInput): Effect.Effect<void, ProjectNotFound>;
	}
>()("dashboard/projects/Projects") {
	static readonly layerMemory = (seed: ReadonlyArray<Project>) =>
		Layer.effect(
			Projects,
			Effect.gen(function* () {
				const projects = yield* Ref.make<ReadonlyMap<string, Project>>(
					new Map(seed.map((project) => [project.id, project])),
				);

				const get = Effect.fn("Projects.get")(function* (id: string) {
					const project = (yield* Ref.get(projects)).get(id);
					if (project === undefined) return yield* new ProjectNotFound({ id });
					return project;
				});

				return Projects.of({
					get,
					moveService: Effect.fn("Projects.moveService")(function* ({
						projectId,
						serviceId,
						position,
					}) {
						const project = yield* get(projectId);
						yield* Ref.update(projects, (current) =>
							new Map(current).set(
								projectId,
								withServicePosition(project, serviceId, position),
							),
						);
					}),
				});
			}),
		);
}

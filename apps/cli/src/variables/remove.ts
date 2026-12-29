import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium } from "../folium";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const remove = Command.make(
	"remove",
	{
		service: serviceArgument,
		names: Argument.String("name").pipe(
			Argument.withDescription("One or more variable names"),
			Argument.atLeast(1),
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("env.remove")(function* ({
		service,
		names,
		project: wanted,
		wait,
	}) {
		const folium = yield* Folium;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const { hasChanged, redeployedIds } = yield* folium.EditVariables({
			serviceId,
			set: {},
			remove: names,
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			hasChanged,
			isOurs: ({ id }) => redeployedIds.includes(id),
		});
	}),
).pipe(
	Command.withAlias("rm"),
	Command.withDescription("Remove variables from a service, and redeploy it"),
	Command.provide(Folium.layer),
);

import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium } from "../folium";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const push = Command.make(
	"push",
	{
		service: serviceArgument,
		variables: Argument.FileText("file").pipe(
			Argument.withDescription("The .env file to send"),
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("env.push")(function* ({
		service,
		variables,
		project: wanted,
		wait,
	}) {
		const folium = yield* Folium;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const { hasChanged, redeployedIds } = yield* folium.SetVariables({
			serviceId,
			variables,
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			hasChanged,
			isOurs: ({ id }) => redeployedIds.includes(id),
		});
	}),
).pipe(
	Command.withDescription(
		"Replace all of a service’s variables with a .env file, and redeploy it",
	),
	Command.provide(Folium.layer),
);

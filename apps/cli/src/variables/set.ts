import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium } from "../folium";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const set = Command.make(
	"set",
	{
		service: serviceArgument,
		variables: Argument.String("NAME=value").pipe(
			Argument.withDescription("One or more variables"),
			Argument.atLeast(1),
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("env.set")(function* ({
		service,
		variables,
		project: wanted,
		wait,
	}) {
		const folium = yield* Folium;
		const bad = variables.findIndex((text) => !/^[a-z_]\w*=/i.test(text));
		if (bad !== -1) {
			return yield* new CliFailure({
				code: "bad_usage",
				message: `Variable ${bad + 1} isn’t written like NAME=value`,
				next: ["folium env set --help"],
			});
		}
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const { hasChanged, redeployedIds } = yield* folium.EditVariables({
			serviceId,
			set: Object.fromEntries(
				variables.map((text) => {
					const split = text.indexOf("=");
					return [text.slice(0, split), text.slice(split + 1)];
				}),
			),
			remove: [],
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			hasChanged,
			isOurs: ({ id }) => redeployedIds.includes(id),
		});
	}),
).pipe(
	Command.withDescription(
		"Set variables on a service. It redeploys the commit that is live, and so does every service that uses a value you changed",
	),
	Command.withShortDescription("Set variables on a service, and redeploy it"),
	Command.withExamples([
		{ command: "folium env set api LOG_LEVEL=debug WORKERS=4" },
		{
			command: `folium env set web 'API_URL=\${{api.PRIVATE_URL}}'`,
			description: "Use another service’s value",
		},
	]),
	Command.provide(Folium.layer),
);

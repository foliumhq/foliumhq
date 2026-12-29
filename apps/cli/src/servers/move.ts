import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium, readNow } from "../folium";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const move = Command.make(
	"move",
	{
		service: serviceArgument,
		server: Argument.String("server").pipe(
			Argument.withDescription(
				"Server name or id. Leave it out to let Folium pick",
			),
			Argument.optional,
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("move")(function* ({ service, server, project: wanted, wait }) {
		const folium = yield* Folium;
		const project = yield* openProject(wanted);
		const { organizationId } = project;
		const { id: serviceId, placement } = yield* findService(project, service);
		const servers = yield* readNow(folium.Servers({ organizationId }));
		const target = Option.map(server, (name) =>
			servers.find((item) => item.id === name || item.name === name),
		);
		if (Option.isSome(target) && target.value === undefined) {
			return yield* new CliFailure({
				code: "not_found",
				message: `There is no server called ${Option.getOrThrow(server)}`,
				next: ["folium servers list"],
			});
		}
		const id = Option.getOrUndefined(target)?.id;
		yield* folium.SetPlacement({
			serviceId,
			placement: {
				isAutomatic: id === undefined,
				serverIds: id === undefined ? placement.serverIds : [id],
			},
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			isOurs: (item) => item.id === serviceId,
		});
	}),
).pipe(
	Command.withDescription("Move a service to another server"),
	Command.withExamples([
		{ command: "folium move api tokyo-1" },
		{ command: "folium move api", description: "Let Folium pick the server" },
	]),
	Command.provide(Folium.layer),
);

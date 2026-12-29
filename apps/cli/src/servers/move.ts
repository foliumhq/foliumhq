import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium, readNow } from "../folium";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";
import { findServer } from "./find-server";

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
		const target = Option.isNone(server)
			? null
			: yield* findServer(servers, server.value);
		const { hasChanged } = yield* folium.SetPlacement({
			serviceId,
			placement: {
				isAutomatic: target === null,
				serverIds: target === null ? placement.serverIds : [target.id],
			},
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			hasChanged,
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

import { DatabaseHost, databaseHostNames } from "@foliumhq/api/hosting";
import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium, readNow } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";
import { openBrowser } from "../session/open-browser";
import { findServer } from "./find-server";

const moveToHost = Effect.fn("moveToHost")(function* (
	serviceId: string,
	host: DatabaseHost,
) {
	const folium = yield* Folium;
	const output = yield* Output;
	const { authorizeUrl } = yield* folium.MoveDatabase({ serviceId, host });
	if (authorizeUrl === null) {
		return yield* output.print(
			{ status: "started", next: ["folium list"] },
			"Started. See it with folium list",
		);
	}
	if (!output.isJson) yield* openBrowser(authorizeUrl);
	yield* output.print(
		{ status: "needs_sign_in", url: authorizeUrl },
		`Connect ${databaseHostNames[host]} in the browser and the move starts by itself:\n${authorizeUrl}`,
	);
});

export const move = Command.make(
	"move",
	{
		service: serviceArgument,
		server: Argument.String("server").pipe(
			Argument.withDescription(
				"Server name or id, or planetscale for a Postgres database. Leave it out to let Folium pick",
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
		const host = DatabaseHost.literals.find((name) =>
			Option.contains(server, name),
		);
		if (host !== undefined) return yield* moveToHost(serviceId, host);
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
	Command.withDescription(
		"Move a service to another server, or a database to PlanetScale",
	),
	Command.withExamples([
		{ command: "folium move api tokyo-1" },
		{ command: "folium move postgres planetscale" },
		{ command: "folium move api", description: "Let Folium pick the server" },
	]),
	Command.provide(Folium.layer),
);

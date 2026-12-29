import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium } from "../folium";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const connect = Command.make(
	"connect",
	{
		service: serviceArgument,
		database: Argument.String("database").pipe(
			Argument.withDescription("Database name, as “folium list” prints it"),
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("connect")(function* ({
		service,
		database,
		project: wanted,
		wait,
	}) {
		const folium = yield* Folium;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const { id: databaseId } = yield* findService(project, database);
		const { hasChanged, redeployedIds } = yield* folium.ConnectDatabase({
			serviceId,
			databaseId,
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			hasChanged,
			isOurs: ({ id }) => redeployedIds.includes(id),
		});
	}),
).pipe(
	Command.withDescription(
		"Give an app a database’s address, as DATABASE_URL or REDIS_URL, and redeploy it",
	),
	Command.withShortDescription("Connect an app to a database"),
	Command.withExamples([{ command: "folium connect api postgres" }]),
	Command.provide(Folium.layer),
);

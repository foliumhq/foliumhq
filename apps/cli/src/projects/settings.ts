import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "./find-service";
import { openProject, projectFlag } from "./open-project";

export const settings = Command.make(
	"settings",
	{
		service: serviceArgument,
		start: Flag.String("start").pipe(
			Flag.withDescription(
				"Command that starts the app. Empty to let Folium find it",
			),
			Flag.optional,
		),
		health: Flag.String("health").pipe(
			Flag.withDescription(
				"Path that has to answer with a success before a new version goes live. Empty to check /, where only a 5xx fails",
			),
			Flag.optional,
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("settings")(function* ({
		service: name,
		start,
		health,
		project: wanted,
		wait,
	}) {
		const folium = yield* Folium;
		const output = yield* Output;
		const project = yield* openProject(wanted);
		const service = yield* findService(project, name);
		const { startCommand, healthPath } = service.settings;
		if (Option.isNone(start) && Option.isNone(health)) {
			return yield* output.print(
				service.settings,
				`Start command: ${startCommand ?? "automatic"}\nHealth check: ${healthPath ?? "/"}`,
			);
		}
		const { hasChanged } = yield* folium.SetSettings({
			serviceId: service.id,
			settings: {
				startCommand: Option.getOrElse(start, () => startCommand),
				healthPath: Option.getOrElse(health, () => healthPath),
			},
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			hasChanged,
			isOurs: ({ id }) => id === service.id,
		});
	}),
).pipe(
	Command.withDescription(
		"Show or change how a service starts and is checked, and redeploy it",
	),
	Command.withExamples([
		{ command: "folium settings api" },
		{ command: 'folium settings api --start "node server.js"' },
		{ command: "folium settings api --health /health" },
	]),
	Command.provide(Folium.layer),
);

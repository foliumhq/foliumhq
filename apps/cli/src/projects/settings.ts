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
		branch: Flag.String("branch").pipe(
			Flag.withDescription("Branch to deploy, now and on every push to it"),
			Flag.optional,
		),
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
		branch,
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
		if ([branch, start, health].every(Option.isNone)) {
			const { source, deploysOnPush } = service;
			const pushes = deploysOnPush
				? "deploys every push"
				: "run folium repos add to deploy every push";
			return yield* output.print(
				{
					...service.settings,
					branch: source._tag === "Repo" ? source.branch : null,
					deploysOnPush,
				},
				[
					...(source._tag === "Repo"
						? [`Branch: ${source.branch}, ${pushes}`]
						: []),
					`Start command: ${startCommand ?? "automatic"}`,
					`Health check: ${healthPath ?? "/"}`,
				].join("\n"),
			);
		}
		const { hasChanged } = yield* folium.SetSettings({
			serviceId: service.id,
			branch: Option.getOrUndefined(branch),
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
		"Show or change a service’s branch, start command and health check, and redeploy it",
	),
	Command.withExamples([
		{ command: "folium settings api" },
		{ command: "folium settings api --branch next" },
		{ command: 'folium settings api --start "node server.js"' },
		{ command: "folium settings api --health /health" },
	]),
	Command.provide(Folium.layer),
);

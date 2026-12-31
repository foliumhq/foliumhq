import { Effect, Option, Stream } from "effect";
import { Command, Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const logs = Command.make(
	"logs",
	{
		service: serviceArgument,
		follow: Flag.Boolean("follow").pipe(
			Flag.withAlias("f"),
			Flag.withDescription("Keep printing what a live app logs"),
			Flag.withDefault(false),
		),
		deployment: Flag.String("deployment").pipe(
			Flag.withDescription(
				"An older deployment’s id, as “folium deployments” prints it",
			),
			Flag.optional,
		),
		project: projectFlag,
	},
	Effect.fn("logs")(function* ({
		service,
		follow,
		deployment: wantedDeployment,
		project: wanted,
	}) {
		const folium = yield* Folium;
		const output = yield* Output;
		const {
			id: serviceId,
			name,
			deployment,
		} = yield* findService(yield* openProject(wanted), service);
		if (deployment === null) {
			return yield* new CliFailure({
				code: "not_found",
				message: `${name} has no deployments yet`,
				next: [`folium redeploy ${name}`],
			});
		}
		const deploymentId = Option.getOrElse(
			wantedDeployment,
			() => deployment.id,
		);
		if (deploymentId !== deployment.id) {
			const found = yield* readNow(folium.Deployments({ serviceId }));
			if (!found.some(({ id }) => id === deploymentId)) {
				return yield* new CliFailure({
					code: "not_found",
					message: `${deploymentId} isn’t one of ${name}’s last 50 deployments`,
					next: [`folium deployments ${name}`],
				});
			}
		}
		yield* folium
			.DeploymentLogs({
				deploymentId,
				isFollowing: follow,
			})
			.pipe(
				Stream.runForEach(({ phase, at, text }) =>
					output.print({ phase, at, text }, text),
				),
			);
		const finished = yield* readNow(folium.Deployments({ serviceId }));
		const error = finished.find(({ id }) => id === deploymentId)?.error;
		if (error != null) yield* output.print({ error }, `Error: ${error}`);
	}),
).pipe(
	Command.withDescription(
		"Print the logs of a service’s latest deployment, one JSON object per line. Follows it until it’s live or failed, then prints the app’s recent lines",
	),
	Command.withShortDescription("Print the logs of the latest deployment"),
	Command.provide(Folium.layer),
);

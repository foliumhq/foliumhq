import { Effect, Stream } from "effect";
import { Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const logs = Command.make(
	"logs",
	{ service: serviceArgument, project: projectFlag },
	Effect.fn("logs")(function* ({ service, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { name, deployment } = yield* findService(
			yield* openProject(wanted),
			service,
		);
		if (deployment === null) {
			return yield* new CliFailure({
				code: "not_found",
				message: `${name} has no deployments yet`,
				next: [`folium redeploy ${name}`],
			});
		}
		yield* folium
			.DeploymentLogs({ deploymentId: deployment.id })
			.pipe(
				Stream.runForEach(({ phase, at, text }) =>
					output.print({ phase, at, text }, text),
				),
			);
	}),
).pipe(
	Command.withDescription(
		"Print the build and start logs of a service’s latest deployment. Follows it while it runs, one JSON object per line",
	),
	Command.withShortDescription("Print the logs of the latest deployment"),
	Command.provide(Folium.layer),
);

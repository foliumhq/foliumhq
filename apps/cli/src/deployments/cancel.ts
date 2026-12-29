import { isDeploying } from "@foliumhq/api/service-status";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const cancel = Command.make(
	"cancel",
	{ service: serviceArgument, project: projectFlag },
	Effect.fn("cancel")(function* ({ service: name, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const service = yield* findService(yield* openProject(wanted), name);
		const { deployment } = service;
		if (deployment === null || !isDeploying(service)) {
			return yield* new CliFailure({
				code: "unavailable",
				message: `${service.name} isn’t deploying`,
				next: ["folium list"],
			});
		}
		yield* folium.CancelDeployment({ deploymentId: deployment.id });
		yield* output.print(
			{ status: "cancelled", service: service.name },
			`Cancelled the deployment of ${service.name}`,
		);
	}),
).pipe(
	Command.withDescription("Stop a deployment that is running"),
	Command.provide(Folium.layer),
);

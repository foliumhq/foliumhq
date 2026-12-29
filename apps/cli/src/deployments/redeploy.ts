import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium } from "../folium";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";
import { finishDeploy, waitFlag } from "./wait-for-services";

export const redeploy = Command.make(
	"redeploy",
	{ service: serviceArgument, project: projectFlag, wait: waitFlag },
	Effect.fn("redeploy")(function* ({ service, project: wanted, wait }) {
		const folium = yield* Folium;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		yield* folium.Redeploy({ serviceId });
		yield* finishDeploy(wait, {
			projectId: project.id,
			isOurs: ({ id }) => id === serviceId,
		});
	}),
).pipe(
	Command.withDescription("Deploy one service again"),
	Command.provide(Folium.layer),
);

import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "./find-service";
import { openProject, projectFlag } from "./open-project";

export const deleteCommand = Command.make(
	"delete",
	{ service: serviceArgument, project: projectFlag },
	Effect.fn("delete")(function* ({ service: wanted, project }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id, name } = yield* findService(
			yield* openProject(project),
			wanted,
		);
		yield* folium.DeleteService({ serviceId: id });
		yield* output.print(
			{
				status: "deleted",
				service: name,
				id,
				message: "It can be restored for 7 days, with its data",
				next: [`folium restore ${id}`],
			},
			`Deleted ${name}. For 7 days you can bring it back, with its data:\n  folium restore ${name}`,
		);
	}),
).pipe(
	Command.withAlias("rm"),
	Command.withDescription("Stop and delete a service. Restore it for 7 days"),
	Command.provide(Folium.layer),
);

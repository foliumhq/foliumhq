import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const references = Command.make(
	"references",
	{ service: serviceArgument, project: projectFlag },
	Effect.fn("env.references")(function* ({ service, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id } = yield* findService(yield* openProject(wanted), service);
		const found = yield* readNow(folium.References({ serviceId: id }));
		const references = found.map(({ reference }) => reference);
		yield* output.print(
			{ references },
			references.length === 0
				? "No other service in this project yet"
				: references.join("\n"),
		);
	}),
).pipe(
	Command.withDescription(
		"List what a service can use from the others in its project, written the way a variable takes it",
	),
	Command.withShortDescription("List what a service can use from the others"),
	Command.provide(Folium.layer),
);

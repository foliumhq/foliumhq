import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const suggestions = Command.make(
	"suggestions",
	{ service: serviceArgument, project: projectFlag },
	Effect.fn("env.suggestions")(function* ({ service, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id } = yield* findService(yield* openProject(wanted), service);
		const suggestions = yield* readNow(folium.Suggestions({ serviceId: id }));
		yield* output.print(
			{ suggestions },
			suggestions.length === 0
				? "Folium hasn’t found a variable without a value"
				: formatTable(
						suggestions.map(({ name, place, isRequired }) => [
							name,
							place,
							isRequired ? "needed to run" : "",
						]),
					),
		);
	}),
).pipe(
	Command.withDescription(
		"List the variables a service’s code reads that aren’t set yet, and where",
	),
	Command.provide(Folium.layer),
);

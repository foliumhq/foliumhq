import { parseEnv } from "node:util";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

export const list = Command.make(
	"list",
	{ service: serviceArgument, project: projectFlag },
	Effect.fn("env.list")(function* ({ service, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id } = yield* findService(yield* openProject(wanted), service);
		const text = yield* readNow(folium.Variables({ serviceId: id }));
		const names = Object.keys(parseEnv(text));
		yield* output.print(
			{ names },
			names.length === 0 ? "No variables yet" : names.join("\n"),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription(
		"List the names of a service’s variables. Get the values with env pull",
	),
	Command.provide(Folium.layer),
);

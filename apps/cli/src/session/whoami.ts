import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium, readNow } from "../folium";
import { Output } from "../output";

export const whoami = Command.make(
	"whoami",
	{},
	Effect.fn("whoami")(function* () {
		const folium = yield* Folium;
		const output = yield* Output;
		const { user, organizations } = yield* readNow(folium.Session({}));
		const projects = organizations.flatMap(({ projects }) => projects);
		yield* output.print(
			{ email: user.email, name: user.name, organizations, projects },
			[user.email, ...projects.map(({ name }) => `  ${name}`)].join("\n"),
		);
	}),
).pipe(
	Command.withDescription("Show who is logged in and their projects"),
	Command.provide(Folium.layer),
);

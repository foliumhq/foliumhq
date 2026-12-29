import { Effect } from "effect";
import { Command } from "effect/cli";
import { Folium } from "../folium";
import { Output } from "../output";
import { openProject, projectFlag } from "./open-project";
import { formatServices, summarizeService } from "./summarize-service";

export const list = Command.make(
	"list",
	{ project: projectFlag },
	Effect.fn("list")(function* ({ project: wanted }) {
		const output = yield* Output;
		const { id, name, services, imports } = yield* openProject(wanted);
		const reading = imports.map(({ repo, error }) =>
			error === null ? `Reading ${repo}` : `${repo}: ${error}`,
		);
		const isEmpty = services.length === 0 && imports.length === 0;
		yield* output.print(
			{
				project: { id, name },
				services: services.map(summarizeService),
				imports,
			},
			isEmpty
				? `${name} is empty. Run folium deploy <owner/repo>`
				: [formatServices(services), ...reading]
						.filter((line) => line !== "")
						.join("\n"),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List services with their status and address"),
	Command.provide(Folium.layer),
);

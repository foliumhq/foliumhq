import { Effect, FileSystem } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";
import { writePrivateFile } from "../write-private-file";

export const pull = Command.make(
	"pull",
	{
		service: serviceArgument,
		file: Argument.Path("file").pipe(
			Argument.withDescription("Where to write them"),
			Argument.withDefault(".env"),
		),
		force: Flag.Boolean("force").pipe(
			Flag.withDescription("Replace the file if it exists"),
			Flag.withDefault(false),
		),
		project: projectFlag,
	},
	Effect.fn("env.pull")(function* ({ service, file, force, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const fs = yield* FileSystem.FileSystem;
		if (!force && (yield* fs.exists(file))) {
			return yield* new CliFailure({
				code: "file_exists",
				message: `${file} already exists. Replace it with --force`,
				next: [],
			});
		}
		const { id } = yield* findService(yield* openProject(wanted), service);
		const text = yield* readNow(folium.Variables({ serviceId: id }));
		yield* writePrivateFile(file, text);
		const references = text.match(/\$\{\{[^{}]*\}\}/g) ?? [];
		yield* output.print(
			{ file, references },
			references.length === 0
				? `Saved to ${file}`
				: `Saved to ${file}. References are kept as written, without their values: ${references.join(", ")}`,
		);
	}),
).pipe(
	Command.withDescription(
		"Save a service’s variables to a .env file. A reference to another service is kept as written, so env push puts back the same thing",
	),
	Command.withShortDescription("Save a service’s variables to a .env file"),
	Command.provide(Folium.layer),
);

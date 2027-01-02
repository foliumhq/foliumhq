import { MAX_FILE_BYTES } from "@foliumhq/api/volume";
import { Effect, FileSystem, Option, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { finishDeploy, waitFlag } from "../deployments/wait-for-services";
import { Folium } from "../folium";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";
import { writePrivateFile } from "../write-private-file";

const fileArgument = Argument.String("file").pipe(
	Argument.withDescription(
		"File in the volume, as “folium volumes files” prints it",
	),
);

const list = Command.make(
	"list",
	{ project: projectFlag },
	Effect.fn("volumes.list")(function* ({ project: wanted }) {
		const output = yield* Output;
		const { services } = yield* openProject(wanted);
		const volumes = services.flatMap(({ name, volume }) =>
			volume === null ? [] : [{ service: name, ...volume }],
		);
		yield* output.print(
			{ volumes },
			volumes.length === 0
				? "No volumes yet"
				: formatTable(
						volumes.map(({ service, path, isFile }) => [
							service,
							path,
							isFile ? "file" : "folder",
						]),
					),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List the folders and files services keep"),
	Command.provide(Folium.layer),
);

const set = Command.make(
	"set",
	{
		service: serviceArgument,
		path: Argument.String("path").pipe(
			Argument.withDescription("Where the app sees it, like /data"),
		),
		file: Flag.Boolean("file").pipe(
			Flag.withDescription("Keep one file instead of a folder"),
			Flag.withDefault(false),
		),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("volumes.set")(function* ({
		service,
		path,
		file: isFile,
		project: wanted,
		wait,
	}) {
		const folium = yield* Folium;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const { hasChanged } = yield* folium.SetVolume({
			serviceId,
			volume: { path, isFile },
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			hasChanged,
			isOurs: ({ id }) => id === serviceId,
		});
	}),
).pipe(
	Command.withDescription(
		"Keep a folder or file when a service redeploys, and redeploy it",
	),
	Command.withExamples([
		{ command: "folium volumes set api /data" },
		{ command: "folium volumes set api /app/config.yml --file" },
	]),
	Command.provide(Folium.layer),
);

const files = Command.make(
	"files",
	{
		service: serviceArgument,
		folder: Argument.String("folder").pipe(
			Argument.withDescription(
				"Folder in the volume. Leave it out for all of it",
			),
			Argument.withDefault(""),
		),
		project: projectFlag,
	},
	Effect.fn("volumes.files")(function* ({ service, folder, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const found = yield* folium.Files({ serviceId, folders: [folder] });
		yield* output.print(
			{ files: found },
			found.length === 0
				? "No files yet"
				: formatTable(
						found.map(({ path, isFolder, size }) => [
							isFolder ? `${path}/` : path,
							isFolder ? "" : `${size} bytes`,
						]),
					),
		);
	}),
).pipe(
	Command.withDescription("List the files in a service’s volume"),
	Command.provide(Folium.layer),
);

const pull = Command.make(
	"pull",
	{
		service: serviceArgument,
		file: fileArgument,
		to: Argument.Path("to").pipe(
			Argument.withDescription("Where to save it. Its own name by default"),
			Argument.optional,
		),
		force: Flag.Boolean("force").pipe(
			Flag.withDescription("Replace the file if it exists"),
			Flag.withDefault(false),
		),
		project: projectFlag,
	},
	Effect.fn("volumes.pull")(function* ({
		service,
		file,
		to,
		force,
		project: wanted,
	}) {
		const folium = yield* Folium;
		const output = yield* Output;
		const fs = yield* FileSystem.FileSystem;
		const paths = yield* Path.Path;
		const target = Option.getOrElse(to, () => paths.basename(file));
		if (!force && (yield* fs.exists(target))) {
			return yield* new CliFailure({
				code: "file_exists",
				message: `${target} already exists. Add --force to replace it`,
				next: [`folium volumes pull ${service} ${file} ${target} --force`],
			});
		}
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const content = yield* folium.ReadFile({ serviceId, path: file });
		yield* writePrivateFile(target, content);
		yield* output.print({ file: target }, `Saved ${file} to ${target}`);
	}),
).pipe(
	Command.withDescription("Copy a file from a service’s volume to here"),
	Command.provide(Folium.layer),
);

const push = Command.make(
	"push",
	{
		service: serviceArgument,
		from: Argument.File("from", { mustExist: true }).pipe(
			Argument.withDescription("The file to send"),
		),
		file: fileArgument.pipe(Argument.optional),
		project: projectFlag,
		wait: waitFlag,
	},
	Effect.fn("volumes.push")(function* ({
		service,
		from,
		file,
		project: wanted,
		wait,
	}) {
		const folium = yield* Folium;
		const fs = yield* FileSystem.FileSystem;
		const paths = yield* Path.Path;
		const content = yield* fs.readFile(from);
		if (content.length > MAX_FILE_BYTES) {
			return yield* new CliFailure({
				code: "unavailable",
				message: `${from} is bigger than 10 MB. Copy it to the server instead`,
				next: [],
			});
		}
		const project = yield* openProject(wanted);
		const { id: serviceId, volume } = yield* findService(project, service);
		const own = volume?.isFile ? volume.path : from;
		yield* folium.SaveFile({
			serviceId,
			path: Option.getOrElse(file, () => paths.basename(own)),
			content,
			isRedeploying: true,
		});
		yield* finishDeploy(wait, {
			projectId: project.id,
			isOurs: ({ id }) => id === serviceId,
		});
	}),
).pipe(
	Command.withDescription(
		"Put a file in a service’s volume, and redeploy the service",
	),
	Command.withExamples([
		{ command: "folium volumes push api config.yml" },
		{ command: "folium volumes push api local.yml config.yml" },
	]),
	Command.provide(Folium.layer),
);

const remove = Command.make(
	"remove",
	{ service: serviceArgument, file: fileArgument, project: projectFlag },
	Effect.fn("volumes.remove")(function* ({ service, file, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		yield* folium.DeleteFile({ serviceId, path: file });
		yield* output.print({ status: "deleted", file }, `Deleted ${file}`);
	}),
).pipe(
	Command.withAlias("rm"),
	Command.withDescription("Delete a file from a service’s volume for good"),
	Command.provide(Folium.layer),
);

export const volumes = Command.make("volumes").pipe(
	Command.withDescription("Keep folders and files, and edit what’s in them"),
	Command.withSubcommands([list, set, files, pull, push, remove]),
);

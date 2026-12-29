import { Config, Effect, FileSystem, Path, Schema } from "effect";
import { writePrivateFile } from "./write-private-file";

const Credentials = Schema.Struct({ url: Schema.String, token: Schema.String });
type Credentials = typeof Credentials.Type;

const CredentialsFile = Schema.fromJsonString(Credentials);

export const homeFolder = Config.String("HOME").pipe(
	Config.orElse(() => Config.String("USERPROFILE")),
);

const findFile = Effect.gen(function* () {
	const path = yield* Path.Path;
	const folder = yield* Config.String("XDG_CONFIG_HOME").pipe(
		Config.orElse(() =>
			Config.map(homeFolder, (home) => path.join(home, ".config")),
		),
	);
	return path.join(folder, "folium", "credentials.json");
});

export const loadCredentials = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	return yield* fs
		.readFileString(yield* findFile)
		.pipe(Effect.flatMap(Schema.decodeEffect(CredentialsFile)), Effect.option);
});

export const saveCredentials = Effect.fn("saveCredentials")(function* (
	credentials: Credentials,
) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = yield* findFile;
	yield* fs.makeDirectory(path.dirname(file), { recursive: true });
	yield* writePrivateFile(
		file,
		yield* Schema.encodeEffect(CredentialsFile)(credentials),
	);
});

export const removeCredentials = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	yield* fs.remove(yield* findFile, { force: true });
});

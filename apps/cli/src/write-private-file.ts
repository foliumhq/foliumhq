import { Effect, FileSystem, Path } from "effect";

export const writePrivateFile = Effect.fn("writePrivateFile")(function* (
	file: string,
	text: string,
) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const folder = yield* fs.makeTempDirectoryScoped({
		directory: path.dirname(file),
		prefix: ".folium-",
	});
	const draft = path.join(folder, "draft");
	yield* fs.writeFileString(draft, text, { mode: 0o600 });
	yield* fs.rename(draft, file);
}, Effect.scoped);

import { Effect, FileSystem, Path } from "effect";

export const writePrivateFile = Effect.fn("writePrivateFile")(function* (
	file: string,
	content: string | Uint8Array,
) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const folder = yield* fs.makeTempDirectoryScoped({
		directory: path.dirname(file),
		prefix: ".folium-",
	});
	const draft = path.join(folder, "draft");
	const bytes =
		typeof content === "string" ? new TextEncoder().encode(content) : content;
	yield* fs.writeFile(draft, bytes, { mode: 0o600 });
	yield* fs.rename(draft, file);
}, Effect.scoped);

import { MAX_FILE_BYTES } from "@foliumhq/api/volume";
import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { HtmlFiles } from "effect/ui/html";
import { Folium } from "#api/services/folium";
import { getFailure } from "../get-failure";
import { GetFile } from "../queries/get-file";
import { GetFiles } from "../queries/get-files";

export class UploadFiles extends Command.Service<UploadFiles>()(
	"volumes/UploadFiles",
	{
		args: {
			serviceId: Schema.String,
			folder: Schema.String,
			files: Schema.Array(Schema.instanceOf(File)),
		},
		error: Schema.String,
		invalidates: () => [GetFiles, GetFile],
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return Effect.fnUntraced(function* ({ serviceId, folder, files }) {
				const large = files.find(({ size }) => size > MAX_FILE_BYTES);
				if (large !== undefined) {
					return yield* Effect.fail(
						`${large.name} is bigger than 10 MB. Copy it to the server instead`,
					);
				}
				for (const file of files) {
					const content = yield* HtmlFiles.readAsBytes(file).pipe(
						Effect.mapError(() => `Couldn’t read ${file.name}`),
					);
					yield* folium
						.SaveFile({
							serviceId,
							path: folder === "" ? file.name : `${folder}/${file.name}`,
							content,
							isRedeploying: false,
						})
						.pipe(Effect.mapError(getFailure));
				}
			});
		}),
	);
}

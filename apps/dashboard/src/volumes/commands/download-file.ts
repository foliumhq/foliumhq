import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { HtmlFiles } from "effect/ui/html";
import { Folium } from "#api/services/folium";
import { getFailure } from "../get-failure";

export class DownloadFile extends Command.Service<DownloadFile>()(
	"volumes/DownloadFile",
	{
		args: { serviceId: Schema.String, path: Schema.String },
		error: Schema.String,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return Effect.fnUntraced(function* ({ serviceId, path }) {
				const content = yield* folium
					.ReadFile({ serviceId, path })
					.pipe(Effect.mapError(getFailure));
				const name = path.slice(path.lastIndexOf("/") + 1);
				yield* HtmlFiles.download(new File([content.slice()], name));
			});
		}),
	);
}

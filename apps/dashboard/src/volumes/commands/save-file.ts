import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { GetFile } from "../queries/get-file";
import { GetFiles } from "../queries/get-files";

export class SaveFile extends UiRpc.CommandService<SaveFile>()(
	"volumes/SaveFile",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "SaveFile",
		invalidates: ({ serviceId, path }) => [
			GetFiles,
			GetFile.entry({ serviceId, path }),
		],
	},
) {}

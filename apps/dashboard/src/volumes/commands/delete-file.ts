import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { GetFiles } from "../queries/get-files";

export class DeleteFile extends UiRpc.CommandService<DeleteFile>()(
	"volumes/DeleteFile",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "DeleteFile",
		invalidates: () => [GetFiles],
	},
) {}

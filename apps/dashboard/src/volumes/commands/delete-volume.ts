import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class DeleteVolume extends UiRpc.CommandService<DeleteVolume>()(
	"volumes/DeleteVolume",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "DeleteVolume",
	},
) {}

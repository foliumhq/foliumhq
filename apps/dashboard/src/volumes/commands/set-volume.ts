import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class SetVolume extends UiRpc.CommandService<SetVolume>()(
	"volumes/SetVolume",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "SetVolume",
	},
) {}

import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class PurgeServer extends UiRpc.CommandService<PurgeServer>()(
	"servers/PurgeServer",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "PurgeServer",
	},
) {}

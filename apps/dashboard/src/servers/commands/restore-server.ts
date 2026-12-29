import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RestoreServer extends UiRpc.CommandService<RestoreServer>()(
	"servers/RestoreServer",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "RestoreServer",
	},
) {}

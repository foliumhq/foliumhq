import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RestoreService extends UiRpc.CommandService<RestoreService>()(
	"projects/RestoreService",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "RestoreService",
	},
) {}

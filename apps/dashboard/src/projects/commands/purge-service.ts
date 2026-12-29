import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class PurgeService extends UiRpc.CommandService<PurgeService>()(
	"projects/PurgeService",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "PurgeService",
	},
) {}

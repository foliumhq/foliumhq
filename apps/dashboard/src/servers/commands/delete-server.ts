import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class DeleteServer extends UiRpc.CommandService<DeleteServer>()(
	"servers/DeleteServer",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "DeleteServer",
	},
) {}

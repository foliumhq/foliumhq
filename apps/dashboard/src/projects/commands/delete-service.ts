import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class DeleteService extends UiRpc.CommandService<DeleteService>()(
	"projects/DeleteService",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "DeleteService",
	},
) {}

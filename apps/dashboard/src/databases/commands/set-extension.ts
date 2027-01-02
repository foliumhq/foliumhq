import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { ListExtensions } from "../queries/list-extensions";

export class SetExtension extends UiRpc.CommandService<SetExtension>()(
	"databases/SetExtension",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "SetExtension",
		invalidates: () => [ListExtensions],
	},
) {}

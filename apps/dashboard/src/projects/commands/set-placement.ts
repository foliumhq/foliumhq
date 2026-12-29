import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class SetPlacement extends UiRpc.CommandService<SetPlacement>()(
	"projects/SetPlacement",
	{ group: FoliumRpc, client: Folium, tag: "SetPlacement" },
) {}

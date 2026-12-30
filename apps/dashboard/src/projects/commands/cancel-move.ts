import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CancelMove extends UiRpc.CommandService<CancelMove>()(
	"projects/CancelMove",
	{ group: FoliumRpc, client: Folium, tag: "CancelMove" },
) {}

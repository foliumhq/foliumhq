import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ClosePort extends UiRpc.CommandService<ClosePort>()(
	"ports/ClosePort",
	{ group: FoliumRpc, client: Folium, tag: "ClosePort" },
) {}

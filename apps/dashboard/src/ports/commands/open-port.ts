import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class OpenPort extends UiRpc.CommandService<OpenPort>()(
	"ports/OpenPort",
	{ group: FoliumRpc, client: Folium, tag: "OpenPort" },
) {}

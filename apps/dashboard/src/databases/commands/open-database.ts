import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class OpenDatabase extends UiRpc.CommandService<OpenDatabase>()(
	"databases/OpenDatabase",
	{ group: FoliumRpc, client: Folium, tag: "OpenDatabase" },
) {}

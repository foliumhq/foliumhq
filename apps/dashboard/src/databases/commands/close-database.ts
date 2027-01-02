import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CloseDatabase extends UiRpc.CommandService<CloseDatabase>()(
	"databases/CloseDatabase",
	{ group: FoliumRpc, client: Folium, tag: "CloseDatabase" },
) {}

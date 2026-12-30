import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class MoveDatabase extends UiRpc.CommandService<MoveDatabase>()(
	"projects/MoveDatabase",
	{ group: FoliumRpc, client: Folium, tag: "MoveDatabase" },
) {}

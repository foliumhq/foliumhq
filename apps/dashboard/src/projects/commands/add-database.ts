import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class AddDatabase extends UiRpc.CommandService<AddDatabase>()(
	"projects/AddDatabase",
	{ group: FoliumRpc, client: Folium, tag: "AddDatabase" },
) {}

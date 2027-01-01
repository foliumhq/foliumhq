import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class AddImage extends UiRpc.CommandService<AddImage>()(
	"projects/AddImage",
	{ group: FoliumRpc, client: Folium, tag: "AddImage" },
) {}

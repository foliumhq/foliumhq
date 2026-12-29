import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class EditVariables extends UiRpc.CommandService<EditVariables>()(
	"projects/EditVariables",
	{ group: FoliumRpc, client: Folium, tag: "EditVariables" },
) {}

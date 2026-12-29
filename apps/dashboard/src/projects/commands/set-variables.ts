import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class SetVariables extends UiRpc.CommandService<SetVariables>()(
	"projects/SetVariables",
	{ group: FoliumRpc, client: Folium, tag: "SetVariables" },
) {}

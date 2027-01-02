import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ChangeAllowedIps extends UiRpc.CommandService<ChangeAllowedIps>()(
	"databases/ChangeAllowedIps",
	{ group: FoliumRpc, client: Folium, tag: "ChangeAllowedIps" },
) {}

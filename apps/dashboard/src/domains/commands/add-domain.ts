import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class AddDomain extends UiRpc.CommandService<AddDomain>()(
	"domains/AddDomain",
	{ group: FoliumRpc, client: Folium, tag: "AddDomain" },
) {}

import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RemoveDomain extends UiRpc.CommandService<RemoveDomain>()(
	"domains/RemoveDomain",
	{ group: FoliumRpc, client: Folium, tag: "RemoveDomain" },
) {}

import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class OpenBilling extends UiRpc.CommandService<OpenBilling>()(
	"plans/OpenBilling",
	{ group: FoliumRpc, client: Folium, tag: "OpenBilling" },
) {}

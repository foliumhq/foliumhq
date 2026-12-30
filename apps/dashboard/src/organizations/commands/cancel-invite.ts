import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CancelInvite extends UiRpc.CommandService<CancelInvite>()(
	"organizations/CancelInvite",
	{ group: FoliumRpc, client: Folium, tag: "CancelInvite" },
) {}

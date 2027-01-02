import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RenewPublicLogin extends UiRpc.CommandService<RenewPublicLogin>()(
	"databases/RenewPublicLogin",
	{ group: FoliumRpc, client: Folium, tag: "RenewPublicLogin" },
) {}

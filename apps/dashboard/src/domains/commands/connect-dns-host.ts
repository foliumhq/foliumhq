import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ConnectDnsHost extends UiRpc.CommandService<ConnectDnsHost>()(
	"domains/ConnectDnsHost",
	{ group: FoliumRpc, client: Folium, tag: "ConnectDnsHost" },
) {}

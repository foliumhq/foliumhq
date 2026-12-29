import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ConnectDatabase extends UiRpc.CommandService<ConnectDatabase>()(
	"projects/ConnectDatabase",
	{ group: FoliumRpc, client: Folium, tag: "ConnectDatabase" },
) {}

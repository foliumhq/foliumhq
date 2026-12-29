import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CreateServer extends UiRpc.CommandService<CreateServer>()(
	"servers/CreateServer",
	{ group: FoliumRpc, client: Folium, tag: "CreateServer" },
) {}

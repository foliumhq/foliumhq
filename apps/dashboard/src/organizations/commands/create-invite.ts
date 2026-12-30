import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CreateInvite extends UiRpc.CommandService<CreateInvite>()(
	"organizations/CreateInvite",
	{ group: FoliumRpc, client: Folium, tag: "CreateInvite" },
) {}

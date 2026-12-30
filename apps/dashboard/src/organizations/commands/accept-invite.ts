import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class AcceptInvite extends UiRpc.CommandService<AcceptInvite>()(
	"organizations/AcceptInvite",
	{ group: FoliumRpc, client: Folium, tag: "AcceptInvite" },
) {}

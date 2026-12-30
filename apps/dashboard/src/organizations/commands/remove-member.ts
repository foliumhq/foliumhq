import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RemoveMember extends UiRpc.CommandService<RemoveMember>()(
	"organizations/RemoveMember",
	{ group: FoliumRpc, client: Folium, tag: "RemoveMember" },
) {}

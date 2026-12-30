import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class SetMemberRole extends UiRpc.CommandService<SetMemberRole>()(
	"organizations/SetMemberRole",
	{ group: FoliumRpc, client: Folium, tag: "SetMemberRole" },
) {}

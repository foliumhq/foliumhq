import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ChangePlan extends UiRpc.CommandService<ChangePlan>()(
	"plans/ChangePlan",
	{ group: FoliumRpc, client: Folium, tag: "ChangePlan" },
) {}

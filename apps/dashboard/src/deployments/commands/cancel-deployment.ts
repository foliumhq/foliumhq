import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CancelDeployment extends UiRpc.CommandService<CancelDeployment>()(
	"deployments/CancelDeployment",
	{ group: FoliumRpc, client: Folium, tag: "CancelDeployment" },
) {}

import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class SetSettings extends UiRpc.CommandService<SetSettings>()(
	"projects/SetSettings",
	{ group: FoliumRpc, client: Folium, tag: "SetSettings" },
) {}

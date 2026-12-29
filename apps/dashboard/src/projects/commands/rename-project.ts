import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RenameProject extends UiRpc.CommandService<RenameProject>()(
	"projects/RenameProject",
	{ group: FoliumRpc, client: Folium, tag: "RenameProject" },
) {}

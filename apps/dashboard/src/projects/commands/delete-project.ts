import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class DeleteProject extends UiRpc.CommandService<DeleteProject>()(
	"projects/DeleteProject",
	{ group: FoliumRpc, client: Folium, tag: "DeleteProject" },
) {}

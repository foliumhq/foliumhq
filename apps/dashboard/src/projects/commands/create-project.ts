import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CreateProject extends UiRpc.CommandService<CreateProject>()(
	"projects/CreateProject",
	{ group: FoliumRpc, client: Folium, tag: "CreateProject" },
) {}

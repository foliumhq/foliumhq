import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CreateInstallCommand extends UiRpc.CommandService<CreateInstallCommand>()(
	"servers/CreateInstallCommand",
	{ group: FoliumRpc, client: Folium, tag: "CreateInstallCommand" },
) {}

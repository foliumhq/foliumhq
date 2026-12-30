import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RenameOrganization extends UiRpc.CommandService<RenameOrganization>()(
	"organizations/RenameOrganization",
	{ group: FoliumRpc, client: Folium, tag: "RenameOrganization" },
) {}

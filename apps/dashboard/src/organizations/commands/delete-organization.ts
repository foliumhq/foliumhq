import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class DeleteOrganization extends UiRpc.CommandService<DeleteOrganization>()(
	"organizations/DeleteOrganization",
	{ group: FoliumRpc, client: Folium, tag: "DeleteOrganization" },
) {}

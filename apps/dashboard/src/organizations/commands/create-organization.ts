import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CreateOrganization extends UiRpc.CommandService<CreateOrganization>()(
	"organizations/CreateOrganization",
	{ group: FoliumRpc, client: Folium, tag: "CreateOrganization" },
) {}

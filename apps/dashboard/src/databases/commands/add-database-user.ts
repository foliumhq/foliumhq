import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { ListUsers } from "../queries/list-users";

export class AddDatabaseUser extends UiRpc.CommandService<AddDatabaseUser>()(
	"databases/AddDatabaseUser",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "AddDatabaseUser",
		invalidates: () => [ListUsers],
	},
) {}

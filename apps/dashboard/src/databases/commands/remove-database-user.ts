import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { ListUsers } from "../queries/list-users";

export class RemoveDatabaseUser extends UiRpc.CommandService<RemoveDatabaseUser>()(
	"databases/RemoveDatabaseUser",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "RemoveDatabaseUser",
		invalidates: () => [ListUsers],
	},
) {}

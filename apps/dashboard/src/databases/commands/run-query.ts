import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { ListTables } from "../queries/list-tables";

export class RunQuery extends UiRpc.CommandService<RunQuery>()(
	"databases/RunQuery",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "RunQuery",
		mode: "switch",
		invalidates: () => [ListTables],
	},
) {}

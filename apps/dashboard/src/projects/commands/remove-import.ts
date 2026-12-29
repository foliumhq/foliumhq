import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";

export class RemoveImport extends UiRpc.CommandService<RemoveImport>()(
	"projects/RemoveImport",
	{ group: FoliumRpc, client: Folium, tag: "RemoveImport" },
) {}

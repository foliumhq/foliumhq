import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { CanvasPosition } from "@foliumhq/api/project";
import { Schema } from "effect";
import { UiRpc } from "effect/ui";
import { Folium } from "#api/services/folium";
import { WatchProject } from "../queries/watch-project";

export class MoveService extends UiRpc.CommandService<MoveService>()(
	"projects/MoveService",
	{
		group: FoliumRpc,
		client: Folium,
		tag: "MoveService",
		args: {
			projectId: Schema.String,
			serviceId: Schema.String,
			position: CanvasPosition,
		},
		request: ({ serviceId, position }) => ({
			payload: { serviceId, position },
		}),
		mode: "queue",
		runGroup: ["serviceId"],
		optimistic: ({ projectId, serviceId, position }) => [
			WatchProject.patch({ projectId }, (project) => ({
				...project,
				services: project.services.map((service) =>
					service.id === serviceId ? { ...service, position } : service,
				),
			})),
		],
	},
) {}

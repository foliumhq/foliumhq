import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { CanvasPosition } from "@foliumhq/api/project";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";
import { WatchProject } from "../queries/watch-project";

export class MoveService extends Command.Service<MoveService>()(
	"projects/MoveService",
	{
		args: {
			projectId: Schema.String,
			serviceId: Schema.String,
			position: CanvasPosition,
		},
		error: Schema.Union([
			NotFound,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
		mode: "queue",
		group: ["serviceId"],
		optimistic: ({ projectId, serviceId, position }) => [
			WatchProject.patch({ projectId }, (project) => ({
				...project,
				services: project.services.map((service) =>
					service.id === serviceId ? { ...service, position } : service,
				),
			})),
		],
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return ({ serviceId, position }) =>
				folium.MoveService({ serviceId, position });
		}),
	);
}

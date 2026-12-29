import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { ProjectSummary } from "@foliumhq/api/project";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium, isLive } from "#api/services/folium";

export class WatchProjects extends Query.StreamService<WatchProjects>()(
	"projects/WatchProjects",
	{
		args: { organizationId: Schema.String },
		success: Schema.Array(ProjectSummary),
		error: Schema.Union([
			NotFound,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
		server: !isLive,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.Projects(args);
		}),
	);
}

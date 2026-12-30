import { Unauthorized } from "@foliumhq/api/auth";
import { Deployment } from "@foliumhq/api/deployment";
import { NotFound } from "@foliumhq/api/not-found";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class WatchDeployments extends Query.StreamService<WatchDeployments>()(
	"deployments/WatchDeployments",
	{
		args: { serviceId: Schema.String },
		success: Schema.Array(Deployment),
		error: Schema.Union([
			NotFound,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.Deployments(args);
		}),
	);
}

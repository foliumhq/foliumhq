import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";

export class DeployRepo extends Command.Service<DeployRepo>()(
	"projects/DeployRepo",
	{
		args: { projectId: Schema.String, repo: Schema.String },
		error: Schema.Union([
			NotFound,
			Unauthorized,
			Unavailable,
			RpcClientError.RpcClientError,
		]),
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.DeployRepo(args);
		}),
	);
}

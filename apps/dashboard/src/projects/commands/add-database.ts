import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { DatabaseEngine } from "@foliumhq/api/project";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";

export class AddDatabase extends Command.Service<AddDatabase>()(
	"projects/AddDatabase",
	{
		args: { projectId: Schema.String, engine: DatabaseEngine },
		error: Schema.Union([
			NotFound,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.AddDatabase(args);
		}),
	);
}

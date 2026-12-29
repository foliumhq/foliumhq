import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Variable } from "@foliumhq/api/project";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class WatchVariableList extends Query.StreamService<WatchVariableList>()(
	"projects/WatchVariableList",
	{
		args: { serviceId: Schema.String },
		success: Schema.Array(Variable),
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
			return (args) => folium.VariableList(args);
		}),
	);
}

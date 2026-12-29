import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { DeletedServer } from "@foliumhq/api/server";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class WatchDeletedServers extends Query.StreamService<WatchDeletedServers>()(
	"servers/WatchDeletedServers",
	{
		args: { organizationId: Schema.String },
		success: Schema.Array(DeletedServer),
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
			return (args) => folium.DeletedServers(args);
		}),
	);
}

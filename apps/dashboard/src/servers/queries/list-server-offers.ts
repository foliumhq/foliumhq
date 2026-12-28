import { Unauthorized } from "@foliumhq/api/auth";
import { ServerOffer } from "@foliumhq/api/server";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ListServerOffers extends Query.Service<ListServerOffers>()(
	"servers/ListServerOffers",
	{
		args: {},
		success: Schema.Array(ServerOffer),
		error: Schema.Union([Unauthorized, RpcClientError.RpcClientError]),
		staleTime: "5 minutes",
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return () => folium.ServerOffers();
		}),
	);
}

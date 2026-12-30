import { Unauthorized } from "@foliumhq/api/auth";
import { HostOffer } from "@foliumhq/api/project";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ListHostOffers extends Query.Service<ListHostOffers>()(
	"projects/ListHostOffers",
	{
		args: {},
		success: Schema.Array(HostOffer),
		error: Schema.Union([Unauthorized, RpcClientError.RpcClientError]),
		staleTime: "5 minutes",
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return () => folium.HostOffers();
		}),
	);
}

import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { ReceivedInvite } from "@foliumhq/api/organization";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class GetReceivedInvite extends Query.Service<GetReceivedInvite>()(
	"organizations/GetReceivedInvite",
	{
		args: { token: Schema.String },
		success: ReceivedInvite,
		error: Schema.Union([
			NotFound,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
		staleTime: "30 seconds",
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.ReceivedInvite(args);
		}),
	);
}

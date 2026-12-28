import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ConnectDnsHost extends Command.Service<ConnectDnsHost>()(
	"domains/ConnectDnsHost",
	{
		args: { domainId: Schema.String },
		success: Schema.Struct({ authorizeUrl: Schema.NullOr(Schema.String) }),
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
			return (args) => folium.ConnectDnsHost(args);
		}),
	);
}

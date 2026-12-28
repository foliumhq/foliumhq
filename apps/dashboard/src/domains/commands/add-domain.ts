import { Unauthorized } from "@foliumhq/api/auth";
import { DomainTaken } from "@foliumhq/api/domain";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";

export class AddDomain extends Command.Service<AddDomain>()(
	"domains/AddDomain",
	{
		args: { serviceId: Schema.String, name: Schema.String },
		success: Schema.Struct({ domainId: Schema.String }),
		error: Schema.Union([
			NotFound,
			DomainTaken,
			Unauthorized,
			Unavailable,
			RpcClientError.RpcClientError,
		]),
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.AddDomain(args);
		}),
	);
}

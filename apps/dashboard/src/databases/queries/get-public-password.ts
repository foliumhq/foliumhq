import { Unauthorized } from "@foliumhq/api/auth";
import { QueryFailed } from "@foliumhq/api/database";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class GetPublicPassword extends Query.Service<GetPublicPassword>()(
	"databases/GetPublicPassword",
	{
		args: { serviceId: Schema.String, login: Schema.String },
		success: Schema.NullOr(Schema.String),
		error: Schema.Union([
			NotFound,
			Unavailable,
			QueryFailed,
			Unauthorized,
			RpcClientError.RpcClientError,
		]),
		staleTime: "10 seconds",
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return ({ serviceId }) => folium.PublicPassword({ serviceId });
		}),
	);
}

import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { CloudProvider } from "@foliumhq/api/server";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";

export class CreateServer extends Command.Service<CreateServer>()(
	"servers/CreateServer",
	{
		args: { organizationId: Schema.String, provider: CloudProvider },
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
			return (args) => folium.CreateServer(args);
		}),
	);
}

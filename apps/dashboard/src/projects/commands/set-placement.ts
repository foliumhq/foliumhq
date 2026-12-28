import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Placement } from "@foliumhq/api/project";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Command } from "effect/ui";
import { Folium } from "#api/services/folium";

export class SetPlacement extends Command.Service<SetPlacement>()(
	"projects/SetPlacement",
	{
		args: { serviceId: Schema.String, placement: Placement },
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
			return (args) => folium.SetPlacement(args);
		}),
	);
}

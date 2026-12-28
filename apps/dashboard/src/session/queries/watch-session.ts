import { Unauthorized } from "@foliumhq/api/auth";
import { Session } from "@foliumhq/api/session";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium, isLive } from "#api/services/folium";

export class WatchSession extends Query.StreamService<WatchSession>()(
	"session/WatchSession",
	{
		args: {},
		success: Session,
		error: Schema.Union([Unauthorized, RpcClientError.RpcClientError]),
		server: !isLive,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return () => folium.Session({});
		}),
	);
}

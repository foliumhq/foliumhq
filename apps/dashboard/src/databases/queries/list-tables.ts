import { Unauthorized } from "@foliumhq/api/auth";
import { DatabaseTable, QueryFailed } from "@foliumhq/api/database";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class ListTables extends Query.Service<ListTables>()(
	"databases/ListTables",
	{
		args: { serviceId: Schema.String },
		success: Schema.Array(DatabaseTable),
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
			return (args) => folium.Tables(args);
		}),
	);
}

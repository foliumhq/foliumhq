import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { VolumeFile } from "@foliumhq/api/volume";
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

export class GetFiles extends Query.Service<GetFiles>()("volumes/GetFiles", {
	args: {
		serviceId: Schema.String,
		folders: Schema.Array(Schema.String),
	},
	success: Schema.Array(VolumeFile),
	error: Schema.Union([
		NotFound,
		Unavailable,
		Unauthorized,
		RpcClientError.RpcClientError,
	]),
	staleTime: "0 seconds",
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && result.value.length > 0
			? undefined
			: "3 seconds",
	server: false,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) => folium.Files(args);
		}),
	);
}

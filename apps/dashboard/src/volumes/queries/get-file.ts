import { Unauthorized } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect, Option, Schema } from "effect";
import { RpcClientError } from "effect/rpc";
import { Query } from "effect/ui";
import { Folium } from "#api/services/folium";

const toText = Option.liftThrowable((content: Uint8Array) => {
	const text = new TextDecoder("utf-8", {
		fatal: true,
		ignoreBOM: true,
	}).decode(content);
	return text.includes("\0") ? null : text;
});

export class GetFile extends Query.Service<GetFile>()("volumes/GetFile", {
	args: { serviceId: Schema.String, path: Schema.String },
	success: Schema.Struct({ text: Schema.NullOr(Schema.String) }),
	error: Schema.Union([
		NotFound,
		Unavailable,
		Unauthorized,
		RpcClientError.RpcClientError,
	]),
	staleTime: "0 seconds",
	server: false,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const folium = yield* Folium;
			return (args) =>
				folium.ReadFile(args).pipe(
					Effect.map((content) => ({
						text: Option.getOrNull(toText(content)),
					})),
				);
		}),
	);
}

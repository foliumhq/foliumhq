import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import * as LiveClient from "@foliumhq/live/live-client";
import { Context, Effect, Layer, Option, Stream } from "effect";
import { Headers } from "effect/http";
import {
	RpcClient,
	type RpcClientError,
	type RpcGroup,
	RpcSerialization,
} from "effect/rpc";
import { Socket } from "effect/socket";
import { CliFailure } from "./cli-failure";
import { loadCredentials } from "./credentials";

export class Folium extends Context.Service<
	Folium,
	RpcClient.RpcClient<
		RpcGroup.Rpcs<typeof FoliumRpc>,
		RpcClientError.RpcClientError
	>
>()("cli/Folium") {
	static readonly layer = Layer.unwrap(
		Effect.gen(function* () {
			const credentials = yield* loadCredentials;
			if (Option.isNone(credentials)) {
				return yield* new CliFailure({
					code: "not_logged_in",
					message: "You’re not logged in",
					next: ["folium login"],
				});
			}
			const { url, token } = credentials.value;
			return Layer.effect(Folium, LiveClient.make(FoliumRpc)).pipe(
				Layer.provide(RpcClient.layerProtocolSocket()),
				Layer.provide(RpcSerialization.layerNdjson),
				Layer.provide(
					Socket.layerWebSocket(`${url.replace("http", "ws")}/rpc`),
				),
				Layer.provide(Socket.layerWebSocketConstructorGlobal),
				Layer.merge(
					Layer.succeed(
						RpcClient.CurrentHeaders,
						Headers.fromInput({ authorization: `Bearer ${token}` }),
					),
				),
			);
		}),
	);
}

export const readNow = <A, E, R>(query: Stream.Stream<A, E, R>) =>
	Stream.runHead(query).pipe(
		Effect.timeoutOption("10 seconds"),
		Effect.map(Option.flatten),
		Effect.flatMap(
			Option.match({
				onNone: () =>
					new CliFailure({
						code: "unreachable",
						message:
							"Folium didn’t answer. Check your connection and try again",
						next: [],
					}),
				onSome: Effect.succeed,
			}),
		),
	);

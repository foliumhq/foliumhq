import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import * as LiveClient from "@foliumhq/live/live-client";
import { Context, Effect, Layer } from "effect";
import {
	RpcClient,
	type RpcClientError,
	type RpcGroup,
	RpcSerialization,
	RpcTest,
} from "effect/rpc";
import { Socket } from "effect/socket";
import { DemoHandlers } from "./demo-handlers";

export const isLive = import.meta.env.VITE_BACKEND === "live";

export class Folium extends Context.Service<
	Folium,
	RpcClient.RpcClient<
		RpcGroup.Rpcs<typeof FoliumRpc>,
		RpcClientError.RpcClientError
	>
>()("dashboard/api/Folium") {
	static readonly layerDemo = Layer.effect(
		Folium,
		RpcTest.makeClient(FoliumRpc),
	).pipe(
		Layer.provide(DemoHandlers),
		Layer.provide(
			Layer.succeed(Auth, (effect) =>
				Effect.provideService(effect, CurrentUser, {
					id: "demo",
					isAgent: false,
				}),
			),
		),
	);

	static readonly layerLive = Layer.effect(
		Folium,
		LiveClient.make(FoliumRpc),
	).pipe(
		Layer.provide(RpcClient.layerProtocolSocket()),
		Layer.provide(RpcSerialization.layerNdjson),
		Layer.provide(
			Socket.layerWebSocket(
				Effect.sync(() => `${location.origin.replace("http", "ws")}/rpc`),
			),
		),
		Layer.provide(Socket.layerWebSocketConstructorGlobal),
	);

	static readonly layer =
		isLive && !import.meta.env.SSR ? this.layerLive : this.layerDemo;
}

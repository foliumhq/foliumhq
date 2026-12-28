import {
	WorkspaceSnapshot,
	environmentPath,
} from "@foliumhq/protocol/deployment";
import { Effect, Schedule, Schema, Stream } from "effect";
import { Socket } from "effect/socket";
import { Query } from "effect/ui";
import { GetSession } from "#auth";

function watch({
	projectId,
	session,
}: {
	projectId: string | null;
	session: string;
}) {
	return Stream.fromPull(
		Effect.gen(function* () {
			const url = new URL(environmentPath, location.href);
			url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
			url.searchParams.set("session", session);
			if (projectId) url.searchParams.set("project", projectId);
			const socket = yield* Socket.makeWebSocket(url.href);
			return yield* Socket.readerString(socket);
		}),
	).pipe(
		Stream.provide(Socket.layerWebSocketConstructorGlobal),
		Stream.tapError(() => Query.reconnecting),
		Stream.retry(($) =>
			$(
				Schedule.min([
					Schedule.exponential("1 second"),
					Schedule.spaced("30 seconds"),
				]),
			).pipe(
				Schedule.while(
					({ input }) =>
						!(
							input.reason instanceof Socket.SocketCloseError &&
							input.reason.code === 4401
						),
				),
			),
		),
		Stream.mapEffect((frame) =>
			Schema.decodeEffect(Schema.fromJsonString(WorkspaceSnapshot))(frame),
		),
		Stream.mapError(() => "Sign in to continue."),
	);
}

export class WatchEnvironment extends Query.StreamService<WatchEnvironment>()(
	"deployments/WatchEnvironment",
	{
		args: { session: Schema.String, projectId: Schema.NullOr(Schema.String) },
		success: WorkspaceSnapshot,
		error: Schema.String,
		server: false,
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const cache = yield* Query.Cache;
			return (args) =>
				watch(args).pipe(
					Stream.tapError(() => cache.invalidate(GetSession.entry({}))),
				);
		}),
	);
}

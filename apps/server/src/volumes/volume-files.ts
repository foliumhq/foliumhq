import { Unavailable } from "@foliumhq/api/unavailable";
import { Context, Deferred, Effect, Layer, Ref, type Scope } from "effect";
import { SecureRandom } from "effect/crypto";
import type { FileReply, FileRequest } from "../daemon/protocol";

type Result = FileReply["result"];

type Server = { readonly id: string; readonly name: string };

type Connection = {
	readonly send: (request: FileRequest) => Effect.Effect<void>;
	readonly waiting: Map<string, Deferred.Deferred<Result, Unavailable>>;
};

const disconnected = new Unavailable({
	message: "The server disconnected. Try again",
});

const make = Effect.gen(function* () {
	const connections = yield* Ref.make<ReadonlyMap<string, Connection>>(
		new Map(),
	);

	const connect = Effect.fnUntraced(function* (
		serverId: string,
		send: Connection["send"],
	): Effect.fn.Return<
		(reply: FileReply) => Effect.Effect<void>,
		never,
		Scope.Scope
	> {
		const connection: Connection = { send, waiting: new Map() };
		yield* Effect.acquireRelease(
			Ref.update(connections, (current) =>
				new Map(current).set(serverId, connection),
			),
			() =>
				Ref.update(connections, (current) => {
					if (current.get(serverId) !== connection) return current;
					const next = new Map(current);
					next.delete(serverId);
					return next;
				}).pipe(
					Effect.andThen(
						Effect.forEach(
							connection.waiting.values(),
							(reply) => Deferred.fail(reply, disconnected),
							{ discard: true },
						),
					),
				),
		);
		return ({ id, result }) => {
			const reply = connection.waiting.get(id);
			return reply === undefined
				? Effect.void
				: Effect.asVoid(Deferred.succeed(reply, result));
		};
	});

	const findConnection = Effect.fnUntraced(function* (server: Server) {
		const connection = (yield* Ref.get(connections)).get(server.id);
		if (connection === undefined) {
			return yield* new Unavailable({
				message: `${server.name} can’t share its files yet. Run the install command on it again to update it`,
			});
		}
		return connection;
	});

	const request = Effect.fn("VolumeFiles.request")(function* (
		server: Server,
		serviceId: string,
		action: FileRequest["action"],
	) {
		const connection = yield* findConnection(server);
		const id = SecureRandom.uuidV4Unsafe();
		const reply = yield* Deferred.make<Result, Unavailable>();
		connection.waiting.set(id, reply);
		const result = yield* connection.send({ id, serviceId, action }).pipe(
			Effect.andThen(Deferred.await(reply)),
			Effect.timeoutOrElse({
				duration: "1 minute",
				orElse: () =>
					new Unavailable({
						message: `${server.name} took too long to answer. Try again`,
					}),
			}),
			Effect.ensuring(Effect.sync(() => connection.waiting.delete(id))),
		);
		if (result._tag === "Failed") {
			return yield* new Unavailable({ message: result.error });
		}
		return result;
	});

	return { connect, findConnection, request };
});

export class VolumeFiles extends Context.Service<
	VolumeFiles,
	Effect.Success<typeof make>
>()("server/volumes/VolumeFiles") {
	static readonly layer = Layer.effect(VolumeFiles, make);
}

import { Live } from "@foliumhq/live/live";
import { Effect, Schema } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { Socket } from "effect/socket";
import { findServer, getCredential } from "../daemon/find-server";
import { FileReply, FileRequest } from "../daemon/protocol";
import { VolumeFiles } from "./volume-files";

const encodeRequest = Schema.encodeEffect(Schema.fromJsonString(FileRequest));
const decodeReply = Schema.decodeEffect(Schema.fromJsonString(FileReply));

export const FilesSocket = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;
		const volumeFiles = yield* VolumeFiles;

		yield* router.add("GET", "/api/daemon/files", (request) =>
			Effect.gen(function* () {
				const server = yield* live.read(findServer(getCredential(request)));
				if (server === undefined) {
					return HttpServerResponse.empty({ status: 401 });
				}
				const socket = yield* request.upgrade;
				const { write } = yield* socket.writer;
				const pull = yield* Socket.readerString(socket);
				const finish = yield* volumeFiles.connect(server.id, (request) =>
					encodeRequest(request).pipe(
						Effect.flatMap(write),
						Effect.ignore,
					),
				);
				yield* Effect.flatMap(pull, (messages) =>
					Effect.forEach(
						messages,
						(message) => Effect.flatMap(decodeReply(message), finish),
						{ discard: true },
					),
				).pipe(
					Effect.forever,
					Effect.catchTag("SchemaError", (error) =>
						Effect.logWarning("A daemon sent an unknown file reply", error),
					),
					Effect.ignore,
				);
				return HttpServerResponse.empty();
			}).pipe(Effect.scoped),
		);
	}),
);

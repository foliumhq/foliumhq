import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { Effect, Layer, Schedule, Schema, Stream } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Socket } from "effect/socket";
import { Api } from "../api";
import { serverHeartbeats, servers } from "../db/deploy-tables";
import { findWorkloads } from "./find-workloads";
import { handleReport } from "./handle-report";
import { hashToken } from "./hash-token";
import { Desired, Report } from "./protocol";
import { registerServer } from "./register-server";

const encodeDesired = Schema.encodeEffect(Schema.fromJsonString(Desired));
const decodeReport = Schema.decodeEffect(Schema.fromJsonString(Report));

export const RegisterHttp = HttpApiBuilder.group(
	Api,
	"daemon",
	Effect.fnUntraced(function* (handlers) {
		const live = yield* Live;
		return handlers.handle("register", ({ payload }) =>
			live.mutation(registerServer(payload)),
		);
	}),
);

const findServer = Effect.fn("findServer")(function* (credential: string) {
	const db = yield* Reader;
	const [server] = yield* db
		.select({ id: servers.id })
		.from(servers)
		.where(eq(servers.credentialHash, hashToken(credential)));
	return server;
});

export const DaemonSocket = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;

		yield* router.add("GET", "/api/daemon/socket", (request) =>
			Effect.gen(function* () {
				const { authorization = "" } = request.headers;
				const credential = authorization.replace("Bearer ", "");
				const server = yield* live.read(findServer(credential));
				if (server === undefined) {
					return HttpServerResponse.empty({ status: 401 });
				}

				const socket = yield* request.upgrade;
				const { write } = yield* socket.writer;
				const pull = yield* Socket.readerString(socket);
				yield* live.query(findWorkloads(server.id)).pipe(
					Stream.mapEffect((workloads) => encodeDesired({ workloads })),
					Stream.runForEach(write),
					Effect.forkScoped,
				);

				const receive = Effect.fnUntraced(function* (message: string) {
					const report = yield* decodeReport(message);
					yield* live.mutation(handleReport(server.id, report));
				});
				yield* Effect.flatMap(pull, (messages) =>
					Effect.forEach(messages, receive, { discard: true }),
				).pipe(
					Effect.forever,
					Effect.catchTag("SchemaError", (error) =>
						Effect.logWarning("A daemon sent something unknown", error),
					),
					Effect.ignore,
				);
				return HttpServerResponse.empty();
			}).pipe(Effect.scoped),
		);
	}),
);

const markOffline = Effect.fn("markOffline")(function* () {
	const db = yield* Writer;
	const silent = yield* db
		.select({ id: serverHeartbeats.serverId })
		.from(serverHeartbeats)
		.innerJoin(servers, eq(servers.id, serverHeartbeats.serverId))
		.where(
			and(
				eq(servers.status, "online"),
				lt(serverHeartbeats.seenAt, sql`now() - interval '30 seconds'`),
			),
		);
	if (silent.length === 0) return;
	yield* db
		.update(servers)
		.set({ status: "offline" })
		.where(
			inArray(
				servers.id,
				silent.map(({ id }) => id),
			),
		);
});

export const OfflineServers = Layer.effectDiscard(
	Effect.gen(function* () {
		const live = yield* Live;
		yield* live
			.mutation(markOffline())
			.pipe(Effect.repeat(Schedule.spaced("10 seconds")), Effect.forkScoped);
	}),
);

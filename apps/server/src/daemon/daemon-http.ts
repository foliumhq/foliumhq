import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { Effect, Schema, Stream } from "effect";
import {
	HttpRouter,
	type HttpServerRequest,
	HttpServerResponse,
} from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Socket } from "effect/socket";
import { Api } from "../api";
import { getImagePath } from "../builds/get-image";
import { ServerConfig } from "../config";
import { deployments, serverHeartbeats, servers } from "../db/deploy-tables";
import { AppLogs } from "../deployments/app-logs";
import { repeatEvery } from "../repeat-every";
import { findDesired } from "./find-desired";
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

const getCredential = ({ headers }: HttpServerRequest.HttpServerRequest) => {
	const { authorization = "" } = headers;
	return authorization.replace("Bearer ", "");
};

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
		const appLogs = yield* AppLogs;

		yield* router.add("GET", "/api/daemon/socket", (request) =>
			Effect.gen(function* () {
				const server = yield* live.read(findServer(getCredential(request)));
				if (server === undefined) {
					return HttpServerResponse.empty({ status: 401 });
				}

				const socket = yield* request.upgrade;
				const { write } = yield* socket.writer;
				const pull = yield* Socket.readerString(socket);
				yield* live.query(findDesired(server.id)).pipe(
					Stream.zipLatestWith(
						appLogs.watchedOn(server.id),
						(desired, watchedLogs) => ({ ...desired, watchedLogs }),
					),
					Stream.mapEffect((desired) => encodeDesired(desired)),
					Stream.runForEach(write),
					Effect.forkScoped,
				);

				const receive = Effect.fnUntraced(function* (message: string) {
					const report = yield* decodeReport(message);
					if (report._tag === "AppLogs") {
						const { deploymentId, lines } = report;
						return yield* appLogs.add(server.id, deploymentId, lines);
					}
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

const findImage = Effect.fn("findImage")(function* (
	credential: string,
	deploymentId: string,
) {
	const db = yield* Reader;
	const [image] = yield* db
		.select({ id: deployments.id })
		.from(deployments)
		.innerJoin(servers, eq(servers.id, deployments.serverId))
		.where(
			and(
				eq(deployments.id, deploymentId),
				eq(servers.credentialHash, hashToken(credential)),
			),
		);
	return image;
});

export const ImageHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;
		const { imagesPath } = yield* ServerConfig;

		yield* router.add("GET", "/api/daemon/images/:id", (request) =>
			Effect.gen(function* () {
				const { id = "" } = yield* HttpRouter.params;
				const image = yield* live.read(findImage(getCredential(request), id));
				if (image === undefined) {
					return HttpServerResponse.empty({ status: 404 });
				}
				return yield* HttpServerResponse.file(
					getImagePath(imagesPath, image.id),
				);
			}),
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

export const OfflineServers = repeatEvery(
	"10 seconds",
	"OfflineServers",
	Effect.flatMap(Live, (live) => live.mutation(markOffline())),
);

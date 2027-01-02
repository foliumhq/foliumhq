import type { Handler } from "@foliumhq/live/action";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { Effect, FileSystem, Option, Predicate, Schema, Stream } from "effect";
import {
	HttpRouter,
	type HttpServerRequest,
	HttpServerResponse,
} from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Socket } from "effect/socket";
import { Api } from "../api";
import { getImagePath } from "../builds/get-image";
import { ImageBucket } from "../builds/image-bucket";
import { rebuildImage } from "../builds/rebuild-image";
import { ServerConfig } from "../config";
import { Queries } from "../databases/queries";
import { deployments, serverHeartbeats, servers } from "../db/deploy-tables";
import { AppLogs } from "../deployments/app-logs";
import { checkNetwork } from "../network/check-network";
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
		const actions = yield* Effect.context<Handler<"BuildImage">>();
		return handlers
			.handle("check", ({ payload }) =>
				checkNetwork(payload).pipe(Effect.provideService(Live, live)),
			)
			.handle("register", ({ payload }) =>
				live
					.mutation(registerServer(payload))
					.pipe(Effect.provideContext(actions)),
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
		const queries = yield* Queries;

		yield* router.add("GET", "/api/daemon/socket", (request) =>
			Effect.gen(function* () {
				const server = yield* live.read(findServer(getCredential(request)));
				if (server === undefined) {
					return HttpServerResponse.empty({ status: 401 });
				}

				const socket = yield* request.upgrade;
				const { write } = yield* socket.writer;
				const pull = yield* Socket.readerString(socket);
				const { "user-agent": agent = "" } = request.headers;
				const isOutdated = !agent.startsWith("foliumd/");
				const send = live.query(findDesired(server.id)).pipe(
					Stream.zipLatestWith(
						appLogs.watchedOn(server.id),
						(desired, watchedLogs) =>
							desired === null ? null : { ...desired, watchedLogs },
					),
					Stream.zipLatestWith(
						queries.askedOn(server.id, isOutdated),
						(desired, asked) =>
							desired === null ? null : { ...desired, queries: asked },
					),
					Stream.takeWhile(Predicate.isNotNull),
					Stream.mapEffect((desired) => encodeDesired(desired)),
					Stream.runForEach(write),
				);

				const save = Effect.fnUntraced(function* (message: string) {
					const report = yield* decodeReport(message);
					if (report._tag === "AppLogs") {
						const { deploymentId, lines } = report;
						return yield* appLogs.add(server.id, deploymentId, lines);
					}
					if (report._tag === "QueryDone") {
						const { queryId, results } = report;
						return yield* queries.finish(server.id, queryId, results);
					}
					if (report._tag === "QueryFailed") {
						return yield* queries.fail(server.id, report.queryId, report.error);
					}
					yield* live.mutation(handleReport(server.id, report));
				});
				const receive = Effect.flatMap(pull, (messages) =>
					Effect.forEach(messages, save, { discard: true }),
				).pipe(
					Effect.forever,
					Effect.catchTag("SchemaError", (error) =>
						Effect.logWarning("A daemon sent something unknown", error),
					),
				);
				yield* Effect.raceFirst(send, receive).pipe(Effect.ignore);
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
				isNull(servers.purgeAt),
			),
		);
	return image;
});

export const ImageHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;
		const fs = yield* FileSystem.FileSystem;
		const imageBucket = yield* ImageBucket;
		const { imagesPath } = yield* ServerConfig;
		const actions = yield* Effect.context<Handler<"BuildImage">>();

		yield* router.add("GET", "/api/daemon/images/:id", (request) =>
			Effect.gen(function* () {
				const { id = "" } = yield* HttpRouter.params;
				const image = yield* live.read(findImage(getCredential(request), id));
				if (image === undefined) {
					return HttpServerResponse.empty({ status: 404 });
				}
				const path = getImagePath(imagesPath, image.id);
				if (yield* fs.exists(path)) {
					return yield* HttpServerResponse.file(path);
				}
				const link = yield* imageBucket.findLink(image.id);
				if (Option.isSome(link)) {
					return HttpServerResponse.redirect(link.value);
				}
				yield* live
					.mutation(rebuildImage(image.id))
					.pipe(Effect.provideContext(actions));
				return HttpServerResponse.empty({ status: 404 });
			}),
		);
	}),
);

const markOffline = Effect.fn("markOffline")(function* () {
	const db = yield* Writer;
	const silent = yield* db
		.select({ id: servers.id })
		.from(servers)
		.leftJoin(serverHeartbeats, eq(serverHeartbeats.serverId, servers.id))
		.where(
			and(
				inArray(servers.status, ["online", "connecting"]),
				lt(
					sql`coalesce(${serverHeartbeats.seenAt}, ${servers.createdAt})`,
					sql`now() - interval '30 seconds'`,
				),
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

import { PgClient } from "@effect/sql-pg";
import {
	ProjectChange,
	Manage,
	Managed,
	Project,
	workspacePath,
	daemonPath,
	environmentPath,
	Report,
} from "@foliumhq/protocol/deployment";
import {
	Config,
	Effect,
	Layer,
	Option,
	Redacted,
	Schema,
	Stream,
} from "effect";
import {
	HttpRouter,
	type HttpServerRequest,
	HttpServerResponse,
} from "effect/http";
import { Socket } from "effect/socket";
import { openAuth } from "../auth";
import { openEnvironment } from "./environment";

const unauthorized = HttpServerResponse.empty({ status: 401 });
const decodeReport = Schema.decodeUnknownEffect(Schema.fromJsonString(Report));

const routes = HttpRouter.use(
	Effect.fnUntraced(function* (router) {
		const auth = yield* openAuth;
		const environment = yield* openEnvironment;
		const workspace = Effect.fnUntraced(function* (
			request: HttpServerRequest.HttpServerRequest,
		) {
			if (request.headers.origin !== auth.origin) return;
			const session = yield* auth.session(request);
			if (!session) return;
			return yield* environment
				.workspaceFor(session.user.id)
				.pipe(Effect.orDie);
		});
		yield* router.add(
			"POST",
			workspacePath,
			Effect.fnUntraced(function* (request) {
				const id = yield* workspace(request);
				if (!id) return unauthorized;
				const expected = request.headers["x-folium-workspace"];
				if (expected && id !== expected) return unauthorized;
				const action = yield* request.json.pipe(
					Effect.flatMap(Schema.decodeUnknownEffect(Manage)),
					Effect.option,
				);
				if (Option.isNone(action))
					return HttpServerResponse.empty({ status: 400 });
				const [row] = yield* environment
					.manage(id, action.value)
					.pipe(Effect.orDie);
				if (!row) return HttpServerResponse.empty({ status: 409 });
				const result = yield* Schema.decodeUnknownEffect(Managed)(row).pipe(
					Effect.orDie,
				);
				return HttpServerResponse.jsonUnsafe(result, {
					headers: { "Cache-Control": "no-store" },
				});
			}),
		);

		yield* router.add(
			"POST",
			environmentPath,
			Effect.fnUntraced(function* (request) {
				const id = yield* workspace(request);
				if (!id) return unauthorized;
				const input = yield* request.json.pipe(
					Effect.flatMap(Schema.decodeUnknownEffect(ProjectChange)),
					Effect.option,
				);
				if (Option.isNone(input))
					return HttpServerResponse.empty({ status: 400 });
				const rows = yield* environment
					.change(id, input.value.projectId, input.value.change)
					.pipe(Effect.orDie);
				return HttpServerResponse.empty({
					status: rows.length === 0 ? 409 : 204,
				});
			}),
		);

		yield* router.add(
			"GET",
			environmentPath,
			Effect.fnUntraced(
				function* (request) {
					const socket = yield* request.upgrade;
					const pull = yield* Socket.readerString(socket);
					const writer = yield* socket.writer;
					const close = writer.write(
						new Socket.CloseEvent(4401, "Sign in required"),
					);
					const params = new URL(request.url, auth.origin).searchParams;
					const session = yield* auth.session(request);
					if (
						request.headers.origin !== auth.origin ||
						!session ||
						params.get("session") !== session.session.id
					) {
						yield* close;
						return unauthorized;
					}
					const id = yield* environment.workspaceFor(session.user.id);
					if (!id) {
						yield* close;
						return unauthorized;
					}
					const projectId = params.get("project");
					if (projectId !== null && !Schema.is(Project.fields.id)(projectId))
						return HttpServerResponse.empty({ status: 400 });
					yield* environment.watch(id, projectId).pipe(
						Stream.runForEach((snapshot) =>
							Effect.gen(function* () {
								if (!(yield* auth.session(request))) return yield* close;
								yield* writer.write(JSON.stringify(snapshot));
							}),
						),
						Effect.raceFirst(pull),
					);
					return HttpServerResponse.empty();
				},
				Effect.scoped,
				Effect.orElseSucceed(() => HttpServerResponse.empty()),
			),
		);

		yield* router.add(
			"GET",
			daemonPath,
			Effect.fnUntraced(
				function* (request) {
					const bearer = request.headers.authorization;
					if (!bearer?.startsWith("Bearer ")) return unauthorized;
					const token = bearer.slice(7);
					const server = yield* environment.authenticate(token);
					if (!server) return unauthorized;
					const socket = yield* request.upgrade;
					const pull = yield* Socket.readerString(socket);
					const writer = yield* socket.writer;
					const receive = Effect.forever(
						Effect.gen(function* () {
							for (const frame of yield* pull) {
								const report = yield* decodeReport(frame);
								yield* environment.report(token, report);
							}
						}),
					);
					yield* environment.watchServer(server.workspace_id, token).pipe(
						Stream.map((deployments) =>
							deployments === null ? null : JSON.stringify(deployments),
						),
						Stream.changes,
						Stream.runForEach((frame) =>
							writer.write(
								frame ?? new Socket.CloseEvent(4401, "Server token revoked"),
							),
						),
						Effect.raceFirst(receive),
					);
					return HttpServerResponse.empty();
				},
				Effect.scoped,
				Effect.orElseSucceed(() => HttpServerResponse.empty()),
			),
		);
	}),
);

export const DeploymentRoutes = Layer.unwrap(
	Effect.gen(function* () {
		const url = yield* Config.option(Config.NonEmptyString("DATABASE_URL"));
		if (Option.isNone(url)) return Layer.empty;
		return routes.pipe(
			Layer.provide(PgClient.layer({ url: Redacted.make(url.value) })),
		);
	}),
);

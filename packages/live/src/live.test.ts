import { afterAll, beforeAll, expect, test } from "bun:test";
import { BunHttpServer, BunSocket } from "@effect/platform-bun";
import { PgClient } from "@effect/sql-pg";
import { eq, sql as raw } from "drizzle-orm";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import {
	Context,
	Deferred,
	Duration,
	Effect,
	Exit,
	Fiber,
	Layer,
	Queue,
	Random,
	Redacted,
	Schema,
	Scope,
	Stream,
} from "effect";
import { HttpRouter } from "effect/http";
import {
	RpcClient,
	Rpc,
	RpcGroup,
	RpcSerialization,
	RpcServer,
	RpcTest,
} from "effect/rpc";
import * as Action from "./action";
import { Live, Reader, Writer } from "./live";
import * as LiveClient from "./live-client";
import * as LiveHandlers from "./live-handlers";
import * as LiveRpc from "./live-rpc";
import { makeTestPostgres } from "./test-postgres";

const services = pgTable("services", {
	id: text().primaryKey(),
	image: text().notNull(),
	deploys: integer().notNull().default(0),
});

const pullImage = Action.make("PullImage", {
	payload: { id: Schema.String, image: Schema.String },
	success: Schema.String,
});

const PullImageLive = pullImage.toLayer({
	run: ({ image }) =>
		Effect.tryPromise(() =>
			image === "missing"
				? Promise.reject(new Error("No such image"))
				: Promise.resolve(`${image}:latest`),
		),
	onSuccess: Effect.fn("PullImage.onSuccess")(function* ({ id }, image) {
		const db = yield* Writer;
		yield* db.update(services).set({ image }).where(eq(services.id, id));
	}),
	onFailure: Effect.fn("PullImage.onFailure")(function* ({ id }, { message }) {
		const db = yield* Writer;
		yield* db
			.update(services)
			.set({ image: message })
			.where(eq(services.id, id));
	}),
});

class ServicesRpc extends RpcGroup.make(
	LiveRpc.query("Image", {
		payload: { id: Schema.String },
		success: Schema.UndefinedOr(Schema.String),
	}),
	Rpc.make("AddService", {
		payload: { id: Schema.String },
		success: Schema.Void,
	}),
	Rpc.make("Deploy", {
		payload: { id: Schema.String },
		success: Schema.Void,
	}),
	Rpc.make("SetImage", {
		payload: { id: Schema.String, image: Schema.String },
		success: Schema.Void,
		error: Schema.Literal("InvalidImage"),
	}),
) {}

const ServicesLive = LiveHandlers.toLayer(ServicesRpc)({
	Image: Effect.fn("Image")(function* ({ id }) {
		const db = yield* Reader;
		const [service] = yield* db
			.select()
			.from(services)
			.where(eq(services.id, id));
		return service?.image;
	}),
	AddService: Effect.fn("AddService")(function* ({ id }) {
		const db = yield* Writer;
		yield* db.insert(services).values({ id, image: "none" });
	}),
	Deploy: Effect.fn("Deploy")(function* ({ id }) {
		const db = yield* Writer;
		const [service] = yield* db
			.select()
			.from(services)
			.where(eq(services.id, id));
		const deploys = (service?.deploys ?? 0) + 1;
		yield* db.update(services).set({ deploys }).where(eq(services.id, id));
	}),
	SetImage: Effect.fn("SetImage")(function* ({ id, image }) {
		yield* pullImage.schedule({ id, image });
		if (image === "bad") return yield* Effect.fail("InvalidImage" as const);
	}),
});

const postgres = makeTestPostgres();

beforeAll(() => Effect.runPromise(postgres.start), 120_000);

afterAll(() => Effect.runPromise(postgres.stop));

const Database = Layer.unwrap(
	Effect.sync(() => PgClient.layer({ url: Redacted.make(postgres.getUrl()) })),
);
const Tables = Layer.effectDiscard(
	Effect.gen(function* () {
		const client = yield* PgClient.PgClient;
		yield* client`create table if not exists services (
			id text primary key, image text not null, deploys int not null default 0
		)`;
	}),
);
const Server = ServicesLive.pipe(
	Layer.provide(PullImageLive),
	Layer.provideMerge(Live.layer),
	Layer.provide(Tables),
	Layer.provideMerge(Database),
);
const startServer = Layer.build(Layer.fresh(Server));
const makeClient = (server: Context.Context<Layer.Success<typeof Server>>) =>
	RpcTest.makeClient(ServicesRpc).pipe(Effect.provideContext(server));

const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
	effect.pipe(Effect.scoped, Effect.timeout("15 seconds"), Effect.runPromise);

const readImage = (id: string) =>
	Effect.gen(function* () {
		const db = yield* Reader;
		const [service] = yield* db
			.select()
			.from(services)
			.where(eq(services.id, id));
		return service?.image;
	});

test(
	"a query on one server follows an action scheduled on another",
	() =>
		run(
			Effect.gen(function* () {
				const one = yield* Effect.flatMap(startServer, makeClient);
				const other = yield* Effect.flatMap(startServer, makeClient);
				yield* one.AddService({ id: "web" });
				const images = yield* other
					.Image({ id: "web" })
					.pipe(Stream.take(3), Stream.runCollect, Effect.forkChild);
				yield* Effect.sleep("200 millis");
				yield* Effect.flip(one.SetImage({ id: "web", image: "bad" }));
				yield* Effect.sleep("1500 millis");
				yield* one.SetImage({ id: "web", image: "missing" });
				yield* Effect.sleep("500 millis");
				yield* one.SetImage({ id: "web", image: "nginx" });
				expect(yield* Fiber.join(images)).toEqual([
					"none",
					"No such image",
					"nginx:latest",
				]);
			}),
		),
	20_000,
);

test(
	"mutations that touch the same row at once all count",
	() =>
		run(
			Effect.gen(function* () {
				const server = yield* startServer;
				const client = yield* makeClient(server);
				yield* client.AddService({ id: "busy" });
				yield* Effect.all(
					Array.from({ length: 20 }, () => client.Deploy({ id: "busy" })),
					{ concurrency: "unbounded" },
				);
				const sql = Context.get(server, PgClient.PgClient);
				const rows = yield* sql`select deploys from services where id = 'busy'`;
				expect(rows).toEqual([{ deploys: 20 }]);
			}),
		),
	20_000,
);

test(
	"a query catches up after its database connection drops",
	() =>
		run(
			Effect.gen(function* () {
				const server = yield* startServer;
				const client = yield* makeClient(server);
				const sql = Context.get(server, PgClient.PgClient);
				yield* client.AddService({ id: "dropped" });
				const images = yield* client
					.Image({ id: "dropped" })
					.pipe(Stream.take(2), Stream.runCollect, Effect.forkChild);
				yield* Effect.sleep("300 millis");
				yield* sql`select pg_terminate_backend(pid) from pg_stat_activity
				where query ilike 'listen%'`;
				yield* sql`update services set image = 'missed' where id = 'dropped'`;
				expect(yield* Fiber.join(images)).toEqual(["none", "missed"]);
			}),
		),
	20_000,
);

test(
	"a change made while a query is still running is not missed",
	() =>
		run(
			Effect.gen(function* () {
				const server = yield* startServer;
				const live = Context.get(server, Live);
				const sql = Context.get(server, PgClient.PgClient);
				yield* sql`insert into services values ('race', 'none')`;
				const images = yield* live
					.query(
						Effect.gen(function* () {
							const db = yield* Reader;
							yield* db.select({ now: raw`now()` }).from(raw`pg_database`);
							yield* Effect.sleep("300 millis");
							return yield* readImage("race");
						}),
					)
					.pipe(Stream.take(2), Stream.runCollect, Effect.forkChild);
				yield* Effect.sleep("150 millis");
				yield* sql`update services set image = 'new' where id = 'race'`;
				expect(yield* Fiber.join(images)).toEqual(["none", "new"]);
			}),
		),
	20_000,
);

test(
	"slow queries are stopped and do not hold up mutations",
	() =>
		run(
			Effect.gen(function* () {
				const server = yield* startServer;
				const client = yield* makeClient(server);
				const live = Context.get(server, Live);
				yield* client.AddService({ id: "fast" });
				const slow = live.query(
					Effect.flatMap(Reader, (db) =>
						db.select({ slept: raw`pg_sleep(5)` }).from(services),
					),
				);
				const queries = yield* Effect.all(
					Array.from({ length: 30 }, () => Effect.exit(Stream.runDrain(slow))),
					{ concurrency: "unbounded" },
				).pipe(Effect.forkChild);
				yield* Effect.sleep("200 millis");
				const [took] = yield* Effect.timed(client.Deploy({ id: "fast" }));
				expect(Duration.toMillis(took)).toBeLessThan(500);
				const exits = yield* Fiber.join(queries);
				expect(exits.every(({ _tag }) => _tag === "Failure")).toBe(true);
			}),
		),
	20_000,
);

test(
	"an action cut off by a restart continues without repeating its saved steps",
	() =>
		run(
			Effect.gen(function* () {
				const events = yield* Queue.make<string>();
				const isBack = yield* Deferred.make<void>();
				const build = Action.make("Build", { payload: { id: Schema.String } });
				const Builds = build
					.toLayer({
						run: Effect.fn(function* () {
							yield* Action.step("Start", {
								success: Schema.Boolean,
								run: Queue.offer(events, "started"),
							});
							yield* Queue.offer(events, "waiting");
							yield* Deferred.await(isBack);
						}),
						onSuccess: () => Queue.offer(events, "saved"),
						onFailure: (_, { message }) => Queue.offer(events, message),
					})
					.pipe(Layer.provideMerge(Server));
				const first = yield* Scope.make();
				const server = yield* Layer.buildWithScope(Layer.fresh(Builds), first);
				yield* Context.get(server, Live)
					.mutation(build.schedule({ id: "a" }))
					.pipe(Effect.provideContext(server));
				expect(yield* Queue.takeN(events, 2)).toEqual(["started", "waiting"]);
				yield* Scope.close(first, Exit.void);
				yield* Layer.build(Layer.fresh(Builds));
				expect(yield* Queue.take(events)).toBe("waiting");
				yield* Deferred.succeed(isBack, undefined);
				expect(yield* Queue.take(events)).toBe("saved");
				yield* Effect.sleep("1 second");
				expect(yield* Queue.size(events)).toBe(0);
			}),
		),
	20_000,
);

test(
	"an open query reconnects when the server comes back",
	() =>
		run(
			Effect.gen(function* () {
				const port = yield* Random.nextIntBetween(41_000, 50_000);
				const Http = HttpRouter.serve(
					RpcServer.layerHttp({
						group: ServicesRpc,
						path: "/rpc",
						protocol: "websocket",
					}),
					{ disableLogger: true },
				).pipe(
					Layer.provideMerge(Server),
					Layer.provide(RpcSerialization.layerNdjson),
					Layer.provide(
						BunHttpServer.layer({ port, disablePreemptiveShutdown: true }),
					),
				);
				const Protocol = RpcClient.layerProtocolSocket().pipe(
					Layer.provide(BunSocket.layerWebSocket(`ws://127.0.0.1:${port}/rpc`)),
					Layer.provide(RpcSerialization.layerNdjson),
				);
				const first = yield* Scope.make();
				const server = yield* Layer.buildWithScope(Layer.fresh(Http), first);
				yield* Context.get(server, PgClient.PgClient)`
				insert into services values ('restarted', 'before')`;
				const client = yield* LiveClient.make(ServicesRpc).pipe(
					Effect.provideContext(yield* Layer.build(Protocol)),
				);
				const images = yield* client
					.Image({ id: "restarted" })
					.pipe(Stream.take(2), Stream.runCollect, Effect.forkChild);
				yield* Effect.sleep("500 millis");
				yield* Scope.close(first, Exit.void);
				const next = yield* Layer.build(Layer.fresh(Http));
				yield* Context.get(next, PgClient.PgClient)`
				update services set image = 'after' where id = 'restarted'`;
				expect(yield* Fiber.join(images)).toEqual(["before", "after"]);
			}),
		),
	20_000,
);

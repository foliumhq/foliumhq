import { PgClient } from "@effect/sql-pg";
import {
	type EffectDrizzleQueryError,
	EffectLogger,
} from "drizzle-orm/effect-core";
import * as Drizzle from "drizzle-orm/effect-postgres";
import {
	Context,
	Effect,
	Layer,
	Option,
	Predicate,
	Queue,
	Schedule,
	Stream,
} from "effect";
import {
	ClusterWorkflowEngine,
	MessageStorage,
	RunnerAddress,
	SingleRunner,
} from "effect/cluster";
import { Digest, SecureRandom } from "effect/crypto";
import { Reactivity } from "effect/reactivity";
import { SqlClient } from "effect/sql";
import { isSqlError, type SqlError } from "effect/sql/SqlError";
import { WorkflowEngine } from "effect/workflow";
import { getTableNames, type Plan } from "./get-table-names";
import { installTriggers } from "./install-triggers";
import { isConflict } from "./is-conflict";

type Database = Drizzle.EffectPgDatabase;

export type DatabaseError = EffectDrizzleQueryError | SqlError;

export class Reader extends Context.Service<
	Reader,
	Pick<Database, "select" | "selectDistinct" | "selectDistinctOn" | "$count">
>()("live/Reader") {}

export class Writer extends Context.Service<
	Writer,
	Omit<Database, "transaction">
>()("live/Writer") {}

export class Scheduler extends Context.Service<
	Scheduler,
	{
		readonly engine: WorkflowEngine.WorkflowEngine["Service"];
		readonly sql: PgClient.PgClient;
	}
>()("live/Scheduler") {}

type Subscription = {
	readonly reads: Set<string>;
	readonly changes: Set<string>;
	readonly reruns: Queue.Queue<void>;
};

const CurrentSubscription = Context.Reference<Subscription | undefined>(
	"live/CurrentSubscription",
	{ defaultValue: () => undefined },
);

const isDatabaseError = (error: unknown): error is DatabaseError =>
	isSqlError(error) || Predicate.isTagged(error, "EffectDrizzleQueryError");

const dieOnDatabaseError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Effect.catch(effect, (error) =>
		isDatabaseError(error)
			? Effect.die(error)
			: Effect.fail(error as Exclude<E, DatabaseError>),
	);

const Runner = Layer.unwrap(
	Effect.sync(() =>
		SingleRunner.layer({
			shardingConfig: {
				runnerAddress: Option.some(
					RunnerAddress.make(SecureRandom.randomHexUnsafe(8), 0),
				),
				shardsPerGroup: 1,
				shardLockExpiration: "10 seconds",
				entityMessagePollInterval: "1 second",
				entityRegistrationTimeout: "Infinity",
				entityTerminationTimeout: "1 second",
			},
		}),
	),
);

export class Live extends Context.Service<
	Live,
	{
		query<A, E, R>(
			effect: Effect.Effect<A, E, R>,
		): Stream.Stream<A, Exclude<E, DatabaseError>, Exclude<R, Reader>>;
		read<A, E, R>(
			effect: Effect.Effect<A, E, R>,
		): Effect.Effect<A, Exclude<E, DatabaseError>, Exclude<R, Reader>>;
		mutation<A, E, R>(
			effect: Effect.Effect<A, E, R>,
		): Effect.Effect<
			A,
			Exclude<E, DatabaseError>,
			Exclude<R, Reader | Writer | Scheduler>
		>;
	}
>()("live/Live") {
	private static readonly layerWithoutEngine = Layer.effect(
		Live,
		Effect.gen(function* () {
			const sql = yield* PgClient.PgClient;
			const readSql = yield* PgClient.make({
				...sql.config,
				startupParameters: {
					...sql.config.startupParameters,
					statement_timeout: "1000",
				},
			}).pipe(Effect.provide(Reactivity.layer));
			const engine = yield* WorkflowEngine.WorkflowEngine;
			const storage = yield* MessageStorage.MessageStorage;
			yield* sql.withTransaction(installTriggers(sql));

			const subscriptions = new Set<Subscription>();
			const tablesByStatement = new Map<string, ReadonlyArray<string>>();

			const getTables = Effect.fnUntraced(function* (
				statement: string,
				params: ReadonlyArray<unknown>,
			) {
				const known = tablesByStatement.get(statement);
				if (known !== undefined) return known;

				const rows = yield* readSql.unsafe<{
					"QUERY PLAN": ReadonlyArray<{ Plan: Plan }>;
				}>(`explain (generic_plan, format json) ${statement}`, params);
				const tables = rows.flatMap((row) =>
					row["QUERY PLAN"].flatMap(({ Plan }) => getTableNames(Plan)),
				);
				tablesByStatement.set(statement, tables);
				return tables;
			}, Effect.orDie);

			const trackReads = Effect.fnUntraced(function* (
				statement: string,
				params: ReadonlyArray<unknown>,
			) {
				const subscription = yield* CurrentSubscription;
				if (subscription === undefined) return;

				const { reads, changes, reruns } = subscription;
				for (const table of yield* getTables(statement, params)) {
					reads.add(table);
					if (changes.has(table)) Queue.offerUnsafe(reruns, undefined);
				}
			});

			const db = yield* Drizzle.makeWithDefaults();
			const readDb = yield* Drizzle.make().pipe(
				Effect.provideService(PgClient.PgClient, readSql),
				Effect.provideService(EffectLogger, { logQuery: trackReads }),
			);

			yield* Effect.gen(function* () {
				const notifications = yield* sql.listen("live");
				for (const { reruns } of subscriptions) {
					Queue.offerUnsafe(reruns, undefined);
				}
				yield* Stream.fromQueue(notifications).pipe(
					Stream.runForEach(({ payload: table }) =>
						Effect.sync(() => {
							for (const { reads, changes, reruns } of subscriptions) {
								changes.add(table);
								if (reads.has(table)) Queue.offerUnsafe(reruns, undefined);
							}
						}),
					),
				);
			}).pipe(
				Effect.scoped,
				Effect.tapCause((cause) =>
					Effect.logWarning("Live queries lost the database", cause),
				),
				Effect.retry(Schedule.spaced("1 second")),
				Effect.forkScoped,
			);

			const mutationContext = Context.make(Reader, db).pipe(
				Context.add(Writer, db),
				Context.add(Scheduler, { engine, sql }),
				Context.add(
					SqlClient.BeginTransaction,
					"BEGIN ISOLATION LEVEL SERIALIZABLE",
				),
			);
			const queryContext = Context.make(Reader, readDb).pipe(
				Context.add(
					SqlClient.BeginTransaction,
					"BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
				),
			);

			const read = <A, E, R>(
				effect: Effect.Effect<A, E, R>,
				subscription?: Subscription,
			) =>
				effect.pipe(
					readSql.withTransaction,
					Effect.provideContext(
						Context.add(queryContext, CurrentSubscription, subscription),
					),
					dieOnDatabaseError,
				);

			return Live.of({
				read: (effect) => read(effect),
				query: (effect) =>
					Stream.unwrap(
						Effect.gen(function* () {
							const reruns = yield* Queue.sliding<void>(1);
							const subscription = {
								reads: new Set<string>(),
								changes: new Set<string>(),
								reruns,
							};
							yield* Effect.acquireRelease(
								Effect.sync(() => subscriptions.add(subscription)),
								() => Effect.sync(() => subscriptions.delete(subscription)),
							);
							yield* Queue.offer(reruns, undefined);

							return Stream.fromQueue(reruns).pipe(
								Stream.tap(() =>
									Effect.sync(() => subscription.changes.clear()),
								),
								Stream.mapEffect(() => read(effect, subscription)),
								Stream.changes,
							);
						}),
					),
				mutation: (effect) =>
					effect.pipe(
						storage.withTransaction,
						Effect.provideContext(mutationContext),
						Effect.sandbox,
						Effect.retry({
							while: isConflict,
							schedule: Schedule.min([
								Schedule.exponential("5 millis"),
								Schedule.spaced("100 millis"),
							]).pipe(Schedule.jittered),
						}),
						Effect.catch(Effect.failCause),
						Effect.timeoutOrElse({
							duration: "10 seconds",
							orElse: () => Effect.die("A mutation took over 10 seconds"),
						}),
						dieOnDatabaseError,
					),
			});
		}),
	);

	static readonly layer = Live.layerWithoutEngine.pipe(
		Layer.provideMerge(ClusterWorkflowEngine.layer),
		Layer.provideMerge(Runner),
		Layer.provide(Digest.layerWebCrypto),
	);
}

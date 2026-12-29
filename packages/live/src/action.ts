import { PgClient } from "@effect/sql-pg";
import { Cause, Context, Data, Effect, Layer, Schema } from "effect";
import { PersistedQueue } from "effect/persistence";
import {
	type DatabaseError,
	Live,
	type Reader,
	Scheduler,
	type Writer,
} from "./live";

export interface Handler<out Name extends string> {
	readonly _: unique symbol;
	readonly name: Name;
}

type Mutation<R> = Effect.Effect<unknown, DatabaseError, R>;
type MutationServices = Reader | Writer | Scheduler | Handler<string>;

export class ActionFailed extends Data.TaggedError("ActionFailed")<{
	readonly message: string;
	readonly cause: Cause.Cause<unknown>;
}> {}

const getMessage = (cause: Cause.Cause<unknown>) => {
	if (Cause.hasInterruptsOnly(cause))
		return "Interrupted by a restart. Try again";
	const error = Cause.squash(cause);
	const source = Cause.isUnknownError(error) ? error.cause : error;
	return source instanceof Error ? source.message : String(source);
};

export const make = <
	const Name extends string,
	Payload extends Schema.Struct.Fields,
	Success extends Schema.Top = Schema.Void,
>(
	name: Name,
	{ payload }: { readonly payload: Payload; readonly success?: Success },
) => {
	const options = { name, schema: Schema.Struct(payload) };
	type Input = (typeof options.schema)["Type"];
	type Result = Success["Type"];
	const handler = Context.Service<Handler<Name>, true>(`live/Action/${name}`);

	return {
		schedule: Effect.fn(`${name}.schedule`)(function* (input: Input) {
			yield* handler;
			const scheduler = yield* Scheduler;
			const queue = yield* scheduler.make(options);
			yield* queue.offer(input);
		}, Effect.orDie),
		toLayer: <
			E,
			R,
			SuccessR extends MutationServices = never,
			FailureR extends MutationServices = never,
		>({
			run,
			onSuccess = () => Effect.void,
			onFailure,
		}: {
			readonly run: (input: Input) => Effect.Effect<Result, E, R>;
			readonly onSuccess?: (input: Input, result: Result) => Mutation<SuccessR>;
			readonly onFailure: (
				input: Input,
				error: ActionFailed,
			) => Mutation<FailureR>;
		}) =>
			Layer.effect(
				handler,
				Effect.gen(function* () {
					const live = yield* Live;
					const sql = yield* PgClient.PgClient;
					const queue = yield* PersistedQueue.make(options);

					const settle = <R>(id: string, outcome: Mutation<R>) =>
						live.mutation(
							Effect.gen(function* () {
								const settled = yield* sql`
									update effect_queue set state = 'completed', updated_at = now()
									where queue_name = ${name} and id = ${id} and state = 'pending'
									returning id`;
								if (settled.length === 0) return;
								yield* outcome;
							}).pipe(Effect.provideService(handler, true)),
						);

					const worker = queue
						.take((input, { id, attempts }) => {
							const fail = (cause: Cause.Cause<unknown>) => {
								const error = new ActionFailed({
									message: getMessage(cause),
									cause,
								});
								return Effect.logError(`${name} failed`, cause).pipe(
									Effect.andThen(settle(id, onFailure(input, error))),
								);
							};
							if (attempts > 1) return fail(Cause.interrupt());

							return Effect.uninterruptibleMask((restore) =>
								restore(Effect.suspend(() => run(input))).pipe(
									Effect.flatMap((result) =>
										settle(id, onSuccess(input, result)),
									),
									Effect.catchCause(fail),
								),
							);
						})
						.pipe(
							Effect.tapCause((cause) =>
								Effect.logError(`${name} could not save its result`, cause),
							),
							Effect.ignoreCause,
							Effect.forever,
						);
					yield* Effect.all(
						Array.from({ length: 10 }, () => worker),
						{ concurrency: "unbounded", discard: true },
					).pipe(Effect.forkScoped);
					return true as const;
				}),
			),
	};
};

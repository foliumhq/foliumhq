import { PgClient } from "@effect/sql-pg";
import {
	Cause,
	Context,
	Data,
	Effect,
	Exit,
	Layer,
	PartitionedSemaphore,
	Schedule,
	Schema,
} from "effect";
import { Entity, MessageRetention } from "effect/cluster";
import { SecureRandom } from "effect/crypto";
import { Activity, Workflow, WorkflowEngine } from "effect/workflow";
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
	const error = Cause.squash(cause);
	const source = Cause.isUnknownError(error) ? error.cause : error;
	return source instanceof Error ? source.message : String(source);
};

class StepFailed extends Schema.TaggedError<
	StepFailed,
	{ readonly brand: unique symbol }
>()("StepFailed", { message: Schema.String }) {}

export const step = <Success extends Schema.Top, E, R>(
	name: string,
	{
		success,
		run,
	}: {
		readonly success: Success;
		readonly run: Effect.Effect<Success["Type"], E, R>;
	},
) =>
	Activity.make({
		name,
		success,
		error: StepFailed,
		execute: Effect.mapError(
			run,
			(error) => new StepFailed({ message: getMessage(Cause.fail(error)) }),
		),
	});

export const make = <
	const Name extends string,
	Payload extends Schema.Struct.Fields,
	Success extends Schema.Top = Schema.Void,
>(
	name: Name,
	{ payload }: { readonly payload: Payload; readonly success?: Success },
) => {
	const schema = Schema.Struct(payload);
	type Input = (typeof schema)["Type"];
	type Result = Success["Type"];
	const handler = Context.Service<Handler<Name>, true>(`live/Action/${name}`);
	const workflow = Workflow.make(name, {
		payload: { id: Schema.String, input: schema },
		idempotencyKey: ({ id }) => id,
	});

	return {
		schedule: Effect.fn(`${name}.schedule`)(function* (
			input: (typeof schema)["~type.make.in"],
		) {
			yield* handler;
			const { engine, sql } = yield* Scheduler;
			const id = SecureRandom.randomHexUnsafe(16);
			yield* sql`insert into live_actions ${sql.insert({ id })}`;
			yield* workflow
				.execute({ id, input }, { discard: true, detached: true })
				.pipe(Effect.provideService(WorkflowEngine.WorkflowEngine, engine));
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
			takesTurnsBy = () => "",
		}: {
			readonly run: (input: Input) => Effect.Effect<Result, E, R>;
			readonly onSuccess?: (input: Input, result: Result) => Mutation<SuccessR>;
			readonly onFailure: (
				input: Input,
				error: ActionFailed,
			) => Mutation<FailureR>;
			readonly takesTurnsBy?: (input: Input) => string;
		}) => {
			const slots = PartitionedSemaphore.makeUnsafe<string>({ permits: 10 });
			const Run = workflow.toLayer(
				Effect.fnUntraced(function* ({ id, input }) {
					const live = yield* Live;
					const sql = yield* PgClient.PgClient;

					const settle = <R>(outcome: Mutation<R>) =>
						live
							.mutation(
								Effect.gen(function* () {
									const settled = yield* sql`
										delete from live_actions where id = ${id} returning id`;
									if (settled.length === 0) return;
									yield* outcome;
								}).pipe(Effect.provideService(handler, true)),
							)
							.pipe(Effect.sandbox);

					const pending = yield* sql`
						select id from live_actions where id = ${id}`.pipe(
						Effect.retry(Schedule.spaced("1 second")),
					);
					if (pending.length === 0) return;

					const saved = yield* Effect.suspend(() => run(input)).pipe(
						slots.withPermit(takesTurnsBy(input)),
						Effect.flatMap((result) =>
							settle(onSuccess(input, result)).pipe(
								Effect.retry({
									times: 5,
									schedule: Schedule.exponential("200 millis"),
								}),
								Effect.catch(Effect.failCause),
							),
						),
						Effect.exit,
					);
					if (Exit.isSuccess(saved)) return;

					yield* Effect.logError(`${name} failed`, saved.cause);
					const { cause } = saved;
					const error = new ActionFailed({ message: getMessage(cause), cause });
					yield* settle(onFailure(input, error)).pipe(
						Effect.tapError((unsaved) =>
							Effect.logError(`${name} could not save its failure`, unsaved),
						),
						Effect.retry(Schedule.spaced("10 seconds")),
					);
				}, Effect.orDie),
			);
			const Cleanup = MessageRetention.make({
				entity: Entity.make(`Workflow/${name}`, []),
				retention: "1 day",
			});
			return Layer.succeed(handler, true).pipe(
				Layer.merge(Run),
				Layer.merge(Cleanup),
			);
		},
	};
};

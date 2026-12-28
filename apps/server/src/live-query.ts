import { PgClient } from "@effect/sql-pg";
import { Effect, Option, PubSub, Queue, RcMap, Schedule, Stream } from "effect";

export const liveQuery = Effect.gen(function* () {
	const sql = yield* PgClient.PgClient;
	const updates = yield* RcMap.make({
		lookup: (_workspaceId: string) => PubSub.sliding<void>(1),
	});
	const invalidate = (ids: Iterable<string>) =>
		Effect.forEach(
			ids,
			Effect.fnUntraced(function* (id) {
				const channel = yield* RcMap.getOption(updates, id);
				if (Option.isSome(channel))
					yield* PubSub.publish(channel.value, undefined);
			}),
			{ discard: true },
		).pipe(Effect.scoped);

	yield* sql.listen("environment").pipe(
		Effect.flatMap((events) =>
			Effect.gen(function* () {
				yield* invalidate(yield* RcMap.keys(updates));
				return yield* Effect.forever(
					Queue.takeAll(events).pipe(
						Effect.flatMap((batch) =>
							invalidate(new Set(batch.map((event) => event.payload))),
						),
					),
				);
			}),
		),
		Effect.scoped,
		Effect.tapError(Effect.logError),
		Effect.retry(
			Schedule.min([
				Schedule.exponential("1 second"),
				Schedule.spaced("30 seconds"),
			]),
		),
		Effect.forkScoped,
	);
	return <A, E>(workspaceId: string, snapshot: Effect.Effect<A, E>) =>
		Stream.unwrap(
			Effect.gen(function* () {
				const channel = yield* RcMap.get(updates, workspaceId);
				const subscription = yield* PubSub.subscribe(channel);
				return Stream.fromEffect(snapshot).pipe(
					Stream.concat(
						Stream.fromEffectRepeat(
							PubSub.take(subscription).pipe(Effect.andThen(snapshot)),
						),
					),
				);
			}),
		);
});

import { type Duration, Effect, Layer, Schedule } from "effect";

export const repeatEvery = <A, E, R>(
	interval: Duration.Input,
	name: string,
	job: Effect.Effect<A, E, R>,
) =>
	job.pipe(
		Effect.tapCause((cause) => Effect.logWarning(`${name} failed`, cause)),
		Effect.ignoreCause,
		Effect.repeat(Schedule.spaced(interval)),
		Effect.forkScoped,
		Layer.effectDiscard,
	);

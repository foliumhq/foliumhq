import { type Duration, Effect, Layer } from "effect";

export const repeatEvery = <A, E, R>(
	interval: Duration.Input,
	name: string,
	job: Effect.Effect<A, E, R>,
) =>
	job.pipe(
		Effect.tapCause((cause) => Effect.logWarning(`${name} failed`, cause)),
		Effect.ignoreCause,
		Effect.delay(interval),
		Effect.forever,
		Effect.forkScoped,
		Layer.effectDiscard,
	);

import {
	Context,
	type Duration,
	Effect,
	FiberMap,
	Layer,
	Stream,
	SubscriptionRef,
} from "effect";
import type { Rollout } from "#domain/deployments/rollout";
import { ProjectNotFound } from "#domain/projects/project";

export class Deployments extends Context.Service<
	Deployments,
	{
		watch(projectId: string): Stream.Stream<Rollout | null>;
		start(projectId: string): Effect.Effect<void, ProjectNotFound>;
		pause(projectId: string): Effect.Effect<void>;
		resume(projectId: string): Effect.Effect<void>;
		stop(projectId: string): Effect.Effect<void>;
	}
>()("dashboard/deployments/Deployments") {
	static readonly layerMemory = (seed: ReadonlyArray<Rollout>) =>
		Layer.effect(
			Deployments,
			Effect.gen(function* () {
				const templates = new Map(
					seed.map((rollout) => [rollout.projectId, rollout]),
				);
				const rollouts = yield* SubscriptionRef.make<
					ReadonlyMap<string, Rollout>
				>(new Map());
				const fibers = yield* FiberMap.make<string>();

				const update = (
					projectId: string,
					change: (rollout: Rollout) => Rollout,
				) =>
					SubscriptionRef.update(rollouts, (current) => {
						const rollout = current.get(projectId);
						if (rollout === undefined) return current;
						return new Map(current).set(projectId, change(rollout));
					});

				const advance = (rollout: Rollout): Rollout => {
					const currentStep = rollout.currentStep + 1;
					const isLive = currentStep === rollout.steps.length - 1;
					return {
						...rollout,
						currentStep,
						status: isLive ? "live" : "running",
					};
				};

				const run = (projectId: string, firstDelay: Duration.Input) =>
					FiberMap.run(
						fibers,
						projectId,
						Effect.gen(function* () {
							yield* Effect.sleep(firstDelay);
							yield* update(projectId, advance);
							while (
								SubscriptionRef.getUnsafe(rollouts).get(projectId)?.status ===
								"running"
							) {
								yield* Effect.sleep("1550 millis");
								yield* update(projectId, advance);
							}
						}),
					);

				return Deployments.of({
					watch: (projectId) =>
						SubscriptionRef.changes(rollouts).pipe(
							Stream.map((current) => current.get(projectId) ?? null),
							Stream.changes,
						),
					start: Effect.fn("Deployments.start")(function* (projectId) {
						const rollout = templates.get(projectId);
						if (rollout === undefined) {
							return yield* new ProjectNotFound({ id: projectId });
						}
						yield* SubscriptionRef.update(rollouts, (current) =>
							new Map(current).set(projectId, rollout),
						);
						yield* run(projectId, "1550 millis");
					}),
					pause: Effect.fn("Deployments.pause")(function* (projectId) {
						yield* FiberMap.remove(fibers, projectId);
						yield* update(projectId, (rollout) => ({
							...rollout,
							status: "paused",
						}));
					}),
					resume: Effect.fn("Deployments.resume")(function* (projectId) {
						yield* update(projectId, (rollout) => ({
							...rollout,
							status: "running",
						}));
						yield* run(projectId, "1 second");
					}),
					stop: Effect.fn("Deployments.stop")(function* (projectId) {
						yield* FiberMap.remove(fibers, projectId);
						yield* SubscriptionRef.update(rollouts, (current) => {
							const next = new Map(current);
							next.delete(projectId);
							return next;
						});
					}),
				});
			}),
		);
}

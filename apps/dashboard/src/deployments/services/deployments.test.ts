import { expect, test } from "bun:test";
import { Effect, Stream } from "effect";
import { TestClock } from "effect/testing";
import { getReplicaState } from "#domain/deployments/rollout";
import { demoRollout } from "./demo-rollout";
import { Deployments } from "./deployments";

const getRollout = Effect.gen(function* () {
	const deployments = yield* Deployments;
	const [rollout = null] = yield* deployments
		.watch("storefront")
		.pipe(Stream.take(1), Stream.runCollect);
	return rollout;
});

const run = <A, E>(effect: Effect.Effect<A, E, Deployments>) =>
	effect.pipe(
		Effect.provide(Deployments.layerMemory([demoRollout])),
		Effect.provide(TestClock.layer()),
		Effect.runPromise,
	);

test("a rollout updates one replica at a time until it is live", () =>
	run(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			yield* deployments.start("storefront");
			yield* TestClock.adjust("4650 millis");

			const updating = yield* getRollout;
			expect(updating?.steps[updating.currentStep]?.label).toBe(
				"Deploying to app-2",
			);
			expect(getReplicaState(updating, "api", "app-1")).toBe("live");
			expect(getReplicaState(updating, "api", "app-2")).toBe("deploying");
			expect(getReplicaState(updating, "web", "app-1")).toBe("steady");

			yield* TestClock.adjust("1 minute");
			expect((yield* getRollout)?.status).toBe("live");
		}),
	));

test("a paused rollout holds its step until it resumes", () =>
	run(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			yield* deployments.start("storefront");
			yield* TestClock.adjust("1550 millis");
			yield* deployments.pause("storefront");
			yield* TestClock.adjust("1 minute");
			expect(yield* getRollout).toMatchObject({
				currentStep: 1,
				status: "paused",
			});

			yield* deployments.resume("storefront");
			yield* TestClock.adjust("1 second");
			expect(yield* getRollout).toMatchObject({
				currentStep: 2,
				status: "running",
			});

			yield* deployments.stop("storefront");
			expect(yield* getRollout).toBeNull();
		}),
	));

test("starting an unknown project fails with ProjectNotFound", () =>
	run(
		Effect.gen(function* () {
			const deployments = yield* Deployments;
			const error = yield* Effect.flip(deployments.start("missing"));
			expect(error._tag).toBe("ProjectNotFound");
		}),
	));

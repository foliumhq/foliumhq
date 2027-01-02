import { expect, test } from "bun:test";
import { Effect, Fiber, Stream } from "effect";
import type { Query } from "../daemon/protocol";
import { Queries } from "./queries";

const query: Query = {
	id: "query",
	deploymentId: "postgres",
	engine: "postgres",
	text: "insert into orders default values",
};

test("a server that reconnects isn't asked again for what it was running", () =>
	Effect.gen(function* () {
		const queries = yield* Queries;
		const connect = (until: (asked: ReadonlyArray<Query>) => boolean) =>
			queries
				.askedOn("server", false)
				.pipe(
					Stream.takeUntil(until),
					Stream.runCollect,
					Effect.scoped,
					Effect.forkChild({ startImmediately: true }),
				);

		const first = yield* connect(() => false);
		const asking = yield* queries
			.ask("server", query)
			.pipe(Effect.flip, Effect.forkChild({ startImmediately: true }));
		yield* Effect.sleep("20 millis");
		const second = yield* connect(() => true);

		expect(yield* Fiber.join(second)).toEqual([[]]);
		expect((yield* Fiber.join(asking))._tag).toBe("Unavailable");
		yield* Fiber.interrupt(first);
	}).pipe(
		Effect.provide(Queries.layer),
		Effect.timeout("3 seconds"),
		Effect.runPromise,
	));

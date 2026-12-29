import { expect, test } from "bun:test";
import { Effect, Fiber, Option, Stream } from "effect";
import { AppLogs } from "./app-logs";

const toLines = (...seconds: ReadonlyArray<number>) =>
	seconds.map((second) => ({
		at: `2026-12-29T08:00:0${second}Z`,
		text: `line ${second}`,
	}));

test("every viewer gets each line once, also when they join late or the daemon reconnects", () =>
	Effect.gen(function* () {
		const appLogs = yield* AppLogs;
		const view = (shown: ReadonlyArray<string>, count: number) =>
			appLogs.watch("server", "app", shown).pipe(
				Stream.flatMap(Stream.fromIterable),
				Stream.map(({ text }) => text),
				Stream.take(count),
				Stream.runCollect,
				Effect.forkChild({ startImmediately: true }),
			);
		const first = yield* view(["line 1", "line 2"], 3);
		yield* appLogs.add("server", "app", toLines(1, 2, 3));
		yield* appLogs.add("another server", "app", toLines(9));
		const late = yield* view([], 5);
		yield* Effect.sleep("20 millis");
		yield* appLogs.add("server", "app", toLines(2, 3, 4));
		yield* Effect.sleep("20 millis");
		yield* appLogs.add("server", "app", toLines(5));

		expect(yield* Fiber.join(first)).toEqual(["line 3", "line 4", "line 5"]);
		expect(yield* Fiber.join(late)).toEqual([
			"line 1",
			"line 2",
			"line 3",
			"line 4",
			"line 5",
		]);
		const watched = yield* appLogs.watchedOn("server").pipe(Stream.runHead);
		expect(watched).toMatchObject({ value: [] });
	}).pipe(
		Effect.provide(AppLogs.layer),
		Effect.timeout("3 seconds"),
		Effect.runPromise,
	));

test("a crash that nobody watched is still in the logs after the app restarts", () =>
	Effect.gen(function* () {
		const appLogs = yield* AppLogs;
		const texts = [
			...Array.from({ length: 197 }, (_, index) => `GET /${index}`),
			"TypeError: boom",
			"Listening on 3000",
			"GET /after",
		];
		const lines = texts.map((text, index) => ({
			at: `2026-12-29T08:00:00.${1_000 + index}Z`,
			text,
		}));
		const first = yield* appLogs
			.watch("server", "app", ["Listening on 3000"])
			.pipe(Stream.runHead, Effect.forkChild({ startImmediately: true }));
		yield* appLogs.add("server", "app", lines);
		const shown = yield* Fiber.join(first);
		expect(Option.getOrThrow(shown).map(({ text }) => text)).toEqual(texts);
	}).pipe(
		Effect.provide(AppLogs.layer),
		Effect.timeout("3 seconds"),
		Effect.runPromise,
	));

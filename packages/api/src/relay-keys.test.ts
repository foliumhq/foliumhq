import { expect, test } from "bun:test";
import { Effect, Redacted } from "effect";
import { getRelayKey, signText } from "./relay-keys";

const secret = Redacted.make("test");

test("the relay accepts what Folium signs, and servers expect its key", () =>
	Effect.gen(function* () {
		expect(yield* signText(secret, "server home")).toBe(
			"f6caeeae07920fd26eb21be6c86a184a02d3e4cd2284a754add2b7d9dc011127",
		);
		expect(yield* getRelayKey(secret)).toBe(
			"302a300506032b6570032100b150395dc23c62e6cc00c9d289f61278e587673aaec291490ddbdb4f423c43ff",
		);
	}).pipe(Effect.runPromise));

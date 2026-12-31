import { expect, test } from "bun:test";
import { Effect, Redacted } from "effect";
import { getRelayKey, signClaims } from "./relay-claims";

const secret = Redacted.make("test");

test("the relay accepts what Folium signs, and servers expect its key", () =>
	Effect.gen(function* () {
		const names = [{ name: "shop.com", since: 1 }];
		expect(yield* signClaims(secret, { serverId: "home", names })).toBe(
			'd1e99ac7b8bb465f8842bdd56e407203f57b35f69f3a1bee39ff078664a16185.{"serverId":"home","names":[{"name":"shop.com","since":1}]}',
		);
		expect(yield* getRelayKey(secret)).toBe(
			"302a300506032b6570032100b150395dc23c62e6cc00c9d289f61278e587673aaec291490ddbdb4f423c43ff",
		);
	}).pipe(Effect.runPromise));

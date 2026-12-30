import { expect, test } from "bun:test";
import { signPermission } from "@foliumhq/api/relay-permission";
import { Effect, Redacted, Schema } from "effect";
import { checkPermission, NewProxy } from "./check-permission";

const secret = Redacted.make("test");

const canServe = Effect.fn("canServe")(function* (
	serverId: string,
	domains: ReadonlyArray<string>,
) {
	const permission = yield* signPermission(secret, {
		serverId: "owner",
		name: "shop.com",
	});
	return yield* Schema.decodeUnknownEffect(NewProxy)({
		content: {
			user: { user: serverId },
			proxy_type: "https",
			custom_domains: domains,
			metas: { permission },
		},
	}).pipe(
		Effect.flatMap((request) => checkPermission(secret, request)),
		Effect.orElseSucceed(() => false),
	);
});

test("a permission only opens the domain and server it was signed for", () =>
	Effect.gen(function* () {
		expect(yield* canServe("owner", ["shop.com"])).toBe(true);
		expect(yield* canServe("other", ["shop.com"])).toBe(false);
		expect(yield* canServe("owner", ["bank.com"])).toBe(false);
		expect(yield* canServe("owner", ["shop.com", "bank.com"])).toBe(false);
	}).pipe(Effect.runPromise));

import { expect, test } from "bun:test";
import { signPermission } from "@foliumhq/api/relay-permission";
import { Effect, Redacted, Schema } from "effect";
import { checkPermission, NewProxy } from "./check-permission";

const secret = Redacted.make("test");

const canServe = Effect.fn("canServe")(function* (
	name: string,
	serverId: string,
	proxy: Readonly<Record<string, unknown>>,
) {
	const permission = yield* signPermission(secret, { serverId: "owner", name });
	return yield* Schema.decodeUnknownEffect(NewProxy)({
		content: {
			user: { user: serverId },
			proxy_name: `${serverId}.${name}`,
			metas: { permission },
			...proxy,
		},
	}).pipe(
		Effect.flatMap((request) => checkPermission(secret, request)),
		Effect.orElseSucceed(() => false),
	);
});

const https = (...domains: ReadonlyArray<string>) => ({
	proxy_type: "https",
	custom_domains: domains,
});

test("a permission only opens the domain and server it was signed for", () =>
	Effect.gen(function* () {
		const serve = (serverId: string, ...domains: ReadonlyArray<string>) =>
			canServe("shop.com", serverId, https(...domains));
		expect(yield* serve("owner", "shop.com")).toBe(true);
		expect(yield* serve("other", "shop.com")).toBe(false);
		expect(yield* serve("owner", "bank.com")).toBe(false);
		expect(yield* serve("owner", "shop.com", "bank.com")).toBe(false);
	}).pipe(Effect.runPromise));

test("a permission only opens the port and protocol it was signed for", () =>
	Effect.gen(function* () {
		const serve = (proxy_type: string, remote_port?: number) =>
			canServe("tcp:20001", "owner", { proxy_type, remote_port });
		expect(yield* serve("tcp", 20_001)).toBe(true);
		expect(yield* serve("udp", 20_001)).toBe(false);
		expect(yield* serve("tcp", 20_002)).toBe(false);
		expect(yield* serve("tcp")).toBe(false);
		expect(yield* serve("tcpmux", 20_001)).toBe(false);
	}).pipe(Effect.runPromise));

test("a server can't use another server's traffic", () =>
	Effect.gen(function* () {
		const serve = (proxy_name: string) =>
			canServe("tcp:20001", "owner", {
				proxy_type: "tcp",
				remote_port: 20_001,
				proxy_name,
			});
		expect(yield* serve("owner.tcp-20001")).toBe(true);
		expect(yield* serve("other.tcp-20001")).toBe(false);
		expect(yield* serve("owner-2.tcp-20001")).toBe(false);
	}).pipe(Effect.runPromise));

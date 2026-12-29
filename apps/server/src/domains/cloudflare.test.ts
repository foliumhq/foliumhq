import { expect, test } from "bun:test";
import { ConfigProvider, Effect, Layer } from "effect";
import {
	HttpClient,
	type HttpClientRequest,
	HttpClientResponse,
} from "effect/http";
import { Cloudflare } from "./cloudflare";

const Config = ConfigProvider.layer(
	ConfigProvider.fromUnknown({
		DATABASE_URL: "postgres://unused",
		PUBLIC_URL: "http://localhost:3002",
		AUTH_SECRET: "test",
		APPS_DOMAIN: "folium.run",
		CLOUDFLARE_API_TOKEN: "test",
	}),
);

const publishOver = (content: string) =>
	Effect.gen(function* () {
		const writes: Array<string> = [];
		const answer = ({ method, url }: HttpClientRequest.HttpClientRequest) => {
			if (method !== "GET") {
				writes.push(method);
				return { id: "record" };
			}
			return url.includes("/dns_records")
				? [{ id: "record", content }]
				: [{ id: "zone", account: { id: "account" } }];
		};
		const Http = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.succeed(
					HttpClientResponse.fromWeb(
						request,
						Response.json({ result: answer(request) }),
					),
				),
			),
		);
		const outcome = yield* Effect.gen(function* () {
			const { pointToTunnel } = yield* Cloudflare;
			yield* pointToTunnel({
				name: "shop.folium.run",
				tunnelId: "new",
				ownTunnelIds: ["old", "new"],
			});
			return "published";
		}).pipe(
			Effect.catchTag("AddressTaken", ({ _tag }) => Effect.succeed(_tag)),
			Effect.provide(
				Cloudflare.layer.pipe(Layer.provide(Http), Layer.provide(Config)),
			),
		);
		return { outcome, writes };
	});

test("a free address moves between our servers but never replaces someone else's record", () =>
	Effect.gen(function* () {
		expect(yield* publishOver("old.cfargotunnel.com")).toEqual({
			outcome: "published",
			writes: ["PUT"],
		});
		expect(yield* publishOver("203.0.113.7")).toEqual({
			outcome: "AddressTaken",
			writes: [],
		});
	}).pipe(Effect.runPromise));

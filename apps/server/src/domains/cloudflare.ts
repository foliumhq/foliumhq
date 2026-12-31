import { Context, Data, Effect, Layer, Option, Schema } from "effect";
import {
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
	type HttpMethod,
} from "effect/http";
import { ServerConfig } from "../config";

class CloudflareMissing extends Data.TaggedError("CloudflareMissing")<{
	readonly message: string;
}> {}

const Zones = Schema.Struct({
	result: Schema.Array(
		Schema.Struct({ account: Schema.Struct({ id: Schema.String }) }),
	),
});

const make = Effect.gen(function* () {
	const http = (yield* HttpClient.HttpClient).pipe(
		HttpClient.filterStatusOk,
		HttpClient.retryTransient({ times: 3 }),
	);
	const { apps } = yield* ServerConfig;

	const send = Effect.fnUntraced(function* (
		method: HttpMethod.HttpMethod,
		path: string,
		body?: unknown,
	) {
		if (Option.isNone(apps)) {
			return yield* new CloudflareMissing({
				message: "Set APPS_DOMAIN and CLOUDFLARE_API_TOKEN",
			});
		}
		const request = HttpClientRequest.make(method)(
			`https://api.cloudflare.com/client/v4${path}`,
		).pipe(
			HttpClientRequest.bearerToken(apps.value.cloudflareToken),
			body === undefined
				? (request) => request
				: HttpClientRequest.bodyJsonUnsafe(body),
		);
		return yield* http.execute(request);
	});

	const findZone = Effect.fnUntraced(function* () {
		const domain = Option.map(apps, (value) => value.domain);
		const query = new URLSearchParams({
			name: Option.getOrElse(domain, () => ""),
		});
		const {
			result: [zone],
		} = yield* send("GET", `/zones?${query.toString()}`).pipe(
			Effect.flatMap(HttpClientResponse.schemaBodyJson(Zones)),
			Effect.scoped,
			Effect.timeout("15 seconds"),
		);
		if (zone === undefined) {
			return yield* new CloudflareMissing({
				message: "The Cloudflare token can’t open APPS_DOMAIN",
			});
		}
		return zone;
	});

	const takeScreenshot = Effect.fn("Cloudflare.takeScreenshot")(function* (
		url: string,
	) {
		const { account } = yield* findZone();
		const path = `/accounts/${account.id}/browser-run/screenshot`;
		const image = yield* send("POST", path, {
			url,
			viewport: { width: 1280, height: 720, deviceScaleFactor: 0.8 },
			gotoOptions: { waitUntil: "networkidle2", timeout: 20_000 },
			screenshotOptions: { type: "webp", quality: 80 },
		}).pipe(
			Effect.flatMap(({ arrayBuffer }) => arrayBuffer),
			Effect.scoped,
			Effect.timeout("1 minute"),
		);
		return Buffer.from(image);
	});

	return { takeScreenshot };
});

export class Cloudflare extends Context.Service<
	Cloudflare,
	Effect.Success<typeof make>
>()("server/Cloudflare") {
	static readonly layer = Layer.effect(Cloudflare, make);
}

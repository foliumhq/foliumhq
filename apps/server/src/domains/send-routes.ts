import { sealRoutes, signText } from "@foliumhq/api/relay-keys";
import { Live } from "@foliumhq/live/live";
import {
	Effect,
	Option,
	type Redacted,
	Schedule,
	Schema,
	Stream,
} from "effect";
import {
	FetchHttpClient,
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
} from "effect/http";
import { RelayConfig } from "../config";
import { repeatEvery } from "../repeat-every";
import { findRoutes } from "./find-routes";

const Status = Schema.Struct({
	challenge: Schema.String,
	signature: Schema.String,
});

const sendRoutes = Effect.fn("sendRoutes")(
	function* (address: string, secret: Redacted.Redacted, routes: string) {
		const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
		const url = `http://${address}/.well-known/folium-relay/routes`;
		const { challenge, signature } = yield* http
			.get(url)
			.pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(Status)));
		if (signature === (yield* signText(secret, routes))) return;
		const proof = yield* signText(secret, `routes ${challenge}`);
		const sealed = yield* sealRoutes(secret, challenge, routes);
		yield* HttpClientRequest.put(url).pipe(
			HttpClientRequest.setHeader("authorization", proof),
			HttpClientRequest.bodyUint8Array(sealed),
			http.execute,
		);
	},
	Effect.scoped,
	Effect.timeout("10 seconds"),
	Effect.provideService(FetchHttpClient.RequestInit, { keepalive: false }),
);

const keepSent = (address: string, secret: Redacted.Redacted, routes: string) =>
	sendRoutes(address, secret, routes).pipe(
		Effect.retry({ times: 30, schedule: Schedule.spaced("1 second") }),
		Effect.catch((error) =>
			Effect.logWarning(`Couldn’t reach the relay at ${address}`, error),
		),
		Effect.andThen(Effect.sleep("1 second")),
		Effect.forever,
	);

const keepAllSent = Effect.gen(function* () {
	const live = yield* Live;
	const relay = yield* RelayConfig;
	if (Option.isNone(relay)) return yield* Effect.never;
	const { relays, secret } = relay.value;
	yield* live.query(findRoutes()).pipe(
		Stream.switchMap((routes) =>
			Stream.fromEffectDrain(
				Effect.forEach(
					relays,
					({ address, host }) =>
						keepSent(address, secret, JSON.stringify({ ...routes, host })),
					{ concurrency: "unbounded", discard: true },
				),
			),
		),
		Stream.runDrain,
	);
});

export const RelayRoutes = repeatEvery("1 second", "RelayRoutes", keepAllSent);

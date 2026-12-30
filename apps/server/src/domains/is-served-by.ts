import { Effect } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";

export const isServedBy = Effect.fn("isServedBy")(function* (
	name: string,
	serverId: string,
) {
	const http = yield* HttpClient.HttpClient;
	return yield* http.get(`https://${name}/.well-known/folium`).pipe(
		Effect.flatMap((response) => response.text),
		Effect.map((answer) => answer === serverId),
		Effect.scoped,
		Effect.timeout("10 seconds"),
		Effect.orElseSucceed(() => false),
		Effect.provideService(FetchHttpClient.RequestInit, {
			redirect: "manual",
			keepalive: false,
		}),
	);
});

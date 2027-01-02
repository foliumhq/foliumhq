import { Effect } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Command } from "effect/ui";

export const FindMyIp = Command.make("FindMyIp", { args: {} }, () =>
	HttpClient.get("https://1.1.1.1/cdn-cgi/trace").pipe(
		Effect.flatMap((response) => response.text),
		Effect.timeout("5 seconds"),
		Effect.map((trace) => /^ip=(.+)$/m.exec(trace)?.[1] ?? ""),
		Effect.orElseSucceed(() => ""),
		Effect.provideService(HttpClient.TracerPropagationEnabled, false),
		Effect.provide(FetchHttpClient.layer),
	),
);

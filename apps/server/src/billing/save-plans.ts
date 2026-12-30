import { BunRuntime } from "@effect/platform-bun";
import { PlanId, plans } from "@foliumhq/api/plan";
import { Config, Effect } from "effect";
import {
	FetchHttpClient,
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
} from "effect/http";

const catalog = {
	features: [
		{
			feature_id: "servers",
			name: "Servers",
			type: "metered",
			consumable: false,
		},
	],
	plans: PlanId.literals.map((id) => {
		const { name, dollarsPerMonth, serverLimit } = plans[id];
		const isFree = dollarsPerMonth === 0;
		return {
			plan_id: id,
			name,
			group: "main",
			auto_enable: isFree,
			price: isFree ? null : { amount: dollarsPerMonth, interval: "month" },
			items: [{ feature_id: "servers", included: serverLimit }],
		};
	}),
};

Effect.gen(function* () {
	const http = yield* HttpClient.HttpClient;
	const secretKey = yield* Config.Redacted("AUTUMN_SECRET_KEY");
	yield* HttpClientRequest.post(
		"https://api.useautumn.com/v1/catalog.update",
	).pipe(
		HttpClientRequest.setHeader("x-api-version", "2.8.0"),
		HttpClientRequest.bearerToken(secretKey),
		HttpClientRequest.bodyJsonUnsafe(catalog),
		http.execute,
		Effect.flatMap(HttpClientResponse.filterStatusOk),
		Effect.scoped,
	);
	yield* Effect.log("Saved the plans in Autumn");
}).pipe(Effect.provide(FetchHttpClient.layer), BunRuntime.runMain);

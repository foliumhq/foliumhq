import { Effect, Schema } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { Autumn } from "./autumn";

const BillingUpdated = Schema.Struct({
	type: Schema.Literal("billing.updated"),
	data: Schema.Struct({ customer_id: Schema.String }),
});

const decodeEvent = Schema.decodeEffect(Schema.fromJsonString(BillingUpdated));

export const BillingHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const autumn = yield* Autumn;

		yield* router.add(
			"POST",
			"/api/billing/webhook",
			Effect.fnUntraced(function* (request) {
				const body = yield* request.text;
				if (!(yield* autumn.isFromAutumn(body, request.headers))) {
					return HttpServerResponse.empty({ status: 401 });
				}
				const { data } = yield* decodeEvent(body);
				yield* autumn.refreshPlan(data.customer_id);
				return HttpServerResponse.empty();
			}),
		);

		yield* router.add(
			"GET",
			"/api/billing/return/:id",
			Effect.gen(function* () {
				const { id = "" } = yield* HttpRouter.params;
				yield* autumn.refreshPlan(id).pipe(
					Effect.tapCause((cause) =>
						Effect.logError("Could not refresh a plan", cause),
					),
					Effect.ignore,
				);
				return HttpServerResponse.redirect(`/o/${encodeURIComponent(id)}`);
			}),
		);
	}),
);

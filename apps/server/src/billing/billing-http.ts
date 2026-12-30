import { CurrentUser } from "@foliumhq/api/auth";
import { Live } from "@foliumhq/live/live";
import { Effect, Schema } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { BetterAuth } from "../auth/better-auth";
import { checkMember } from "../projects/find-owned";
import { Autumn } from "./autumn";

const BillingUpdated = Schema.Struct({
	type: Schema.Literal("billing.updated"),
	data: Schema.Struct({ customer_id: Schema.String }),
});

const decodeEvent = Schema.decodeEffect(Schema.fromJsonString(BillingUpdated));

export const BillingHttp = HttpRouter.use((router) =>
	Effect.gen(function* () {
		const live = yield* Live;
		const betterAuth = yield* BetterAuth;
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
			Effect.fnUntraced(function* (request) {
				const { id = "" } = yield* HttpRouter.params;
				yield* Effect.gen(function* () {
					const userId = yield* betterAuth.findUserId(request);
					if (userId === null) return;
					yield* live.read(checkMember(id)).pipe(
						Effect.provideService(CurrentUser, {
							id: userId,
							isAgent: false,
						}),
					);
					yield* autumn.refreshPlan(id);
				}).pipe(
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

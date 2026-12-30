import * as Action from "@foliumhq/live/action";
import { Effect, Schedule, Schema } from "effect";
import { Autumn } from "./autumn";

export const deleteCustomer = Action.make("DeleteCustomer", {
	payload: { organizationId: Schema.String },
});

export const DeleteCustomerLive = deleteCustomer.toLayer({
	run: Effect.fn("DeleteCustomer")(function* ({ organizationId }) {
		const autumn = yield* Autumn;
		yield* autumn.deleteCustomer(organizationId).pipe(
			Effect.retry({
				times: 10,
				schedule: Schedule.exponential("1 second"),
			}),
		);
	}),
	onFailure: ({ organizationId }) =>
		deleteCustomer.schedule({ organizationId }),
});

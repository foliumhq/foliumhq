import { CurrentUser } from "@foliumhq/api/auth";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";

export const checkPerson = Effect.fn("checkPerson")(function* () {
	const { isAgent } = yield* CurrentUser;
	if (!isAgent) return;
	return yield* new Unavailable({
		message:
			"Only a person can delete it for good, on the canvas. It goes away by itself 7 days after it was deleted",
	});
});

import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";
import { checkMember } from "../projects/find-owned";

export const checkOwner = Effect.fn("checkOwner")(function* (
	organizationId: string,
) {
	const { role } = yield* checkMember(organizationId);
	if (role === "owner") return;
	return yield* new Unavailable({
		message: "Only an owner of the organization can do this",
	});
});

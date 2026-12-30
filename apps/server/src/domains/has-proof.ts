import { Effect } from "effect";
import { findTexts } from "./find-addresses";
import { getProofName } from "./get-records";

export const hasProof = Effect.fn("hasProof")(function* (
	name: string,
	organizationId: string,
) {
	const texts = yield* findTexts(getProofName(name)).pipe(
		Effect.orElseSucceed((): ReadonlyArray<string> => []),
	);
	return texts.length > 0 && texts.every((text) => text === organizationId);
});

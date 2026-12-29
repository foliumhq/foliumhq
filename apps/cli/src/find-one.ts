import { Effect } from "effect";
import { CliFailure } from "./cli-failure";

type Named = { readonly id: string; readonly name: string };

export const findOne = Effect.fnUntraced(function* <Item extends Named>(
	items: ReadonlyArray<Item>,
	wanted: string,
	missing: CliFailure,
) {
	const exact = items.find(({ id }) => id === wanted);
	if (exact !== undefined) return exact;
	const [match, ...others] = items.filter(({ name }) => name === wanted);
	if (match === undefined) return yield* missing;
	if (others.length === 0) return match;
	const ids = [match, ...others].map(({ id }) => id).join(", ");
	return yield* new CliFailure({
		code: "bad_usage",
		message: `Several are called ${wanted}. Use an id instead: ${ids}`,
		next: missing.next,
	});
});

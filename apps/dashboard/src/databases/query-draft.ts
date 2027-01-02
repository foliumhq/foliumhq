import { Schema } from "effect";
import { Atom } from "effect/reactivity";
import { UiAtom } from "effect/ui";

const queryDraft = Atom.family((_serviceId: string) =>
	Atom.make("").pipe(Atom.keepAlive),
);

export const QueryDraft = UiAtom.family(queryDraft, {
	name: "QueryDraft",
	schema: Schema.String,
});

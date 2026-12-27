import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

export type QuestionsProps<C> = {
	isInert?: boolean;
	children: C;
};

export function Questions<M, C extends View.Children<M>>(
	h: Html.H<M>,
	{ isInert = false, children }: QuestionsProps<C>,
) {
	return h.section
		.id("questions")
		.class("wrap section questions")
		.attr("inert", isInert ? "" : undefined)
		.children(h.h2("Questions"), h.div(children));
}

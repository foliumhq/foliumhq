import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Plus } from "lucide";
import { Icon } from "./icon";

export type AccordionItemProps<C> = {
	title: string;
	children: C;
};

export function AccordionItem<M, C extends View.Children<M>>(
	h: Html.H<M>,
	{ title, children }: AccordionItemProps<C>,
) {
	return h.details.class("group border-b").children(
		h.summary
			.class(
				"flex cursor-pointer list-none items-center justify-between gap-3 py-5 font-[470] text-[clamp(16px,1.32vw,20px)] tracking-[-0.026em] transition-colors group-first:pt-1.5 [&::-webkit-details-marker]:hidden",
			)
			.children(
				title,
				Icon(h, {
					icon: Plus,
					class:
						"text-muted-foreground transition-transform duration-200 group-open:rotate-45",
				}),
			),
		h.p
			.class(
				"max-w-[62ch] pr-6 pb-6 text-base text-muted-foreground leading-[1.65] tracking-[-0.012em] [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-3",
			)
			.children(children),
	);
}

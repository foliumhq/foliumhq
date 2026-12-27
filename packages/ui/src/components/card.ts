import type { Html } from "effect/ui/html";

export function Card<M>(h: Html.H<M>) {
	return h.div.class(
		"rounded-xl border border-input bg-card px-3.5 text-[15px] text-card-foreground shadow-[0_4px_14px_#0002] sm:px-6",
	);
}

export function CardTitle<M>(h: Html.H<M>) {
	return h.h3.class("py-[21px] font-medium text-base tracking-[-0.02em]");
}

export function CardRow<M>(h: Html.H<M>) {
	return h.div.class(
		"flex h-[68px] items-center gap-3 border-border/70 border-t font-medium text-[13px] sm:h-[78px] sm:text-sm",
	);
}

export function CardRowDetail<M>(h: Html.H<M>) {
	return h.span.class("ml-auto font-normal text-[13px] text-muted-foreground");
}

import type { Html } from "effect/ui/html";

export function TabsList<M>(h: Html.H<M>) {
	return h.div.class("flex justify-between gap-3 md:block md:border-b");
}

export function TabsTrigger<M>(h: Html.H<M>) {
	return h.button.class(
		"group flex max-w-[11ch] cursor-pointer items-center justify-between border-b py-2.5 text-left font-[490] text-[13px] text-muted-foreground leading-[1.3] transition-colors hover:text-accent-foreground data-active:border-current data-active:text-accent-foreground sm:max-w-none sm:text-sm md:w-full md:border-t md:border-b-0 md:py-[17px] md:text-base md:leading-normal md:data-active:border-border",
	);
}

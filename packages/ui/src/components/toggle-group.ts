import { cva, type VariantProps } from "class-variance-authority";
import type { Html } from "effect/ui/html";
import { ToggleGroup as ToggleGroupPrimitive } from "effect/ui/kit";
import { cn } from "../lib/cn";
import { Icon, type IconNode } from "./icon";

const toggleGroupVariants = cva("flex items-center", {
	variants: {
		variant: {
			segmented:
				"relative before:absolute before:-bottom-px before:left-0 before:h-0.5 before:w-[calc(100%/var(--options))] before:translate-x-[calc(var(--pressed)*100%)] before:bg-current before:transition-transform before:duration-420 before:ease-(--ease-spring)",
			underline: "gap-[15px] sm:gap-[22px]",
		},
	},
});

const toggleGroupItemVariants = cva(
	"text-muted-foreground hover:text-accent-foreground aria-pressed:text-accent-foreground relative flex cursor-pointer items-center justify-center gap-2 text-[13px] transition-colors",
	{
		variants: {
			variant: {
				segmented: "h-11 min-w-[110px] flex-1 font-medium sm:h-14 sm:flex-none",
				underline:
					"h-[30px] font-[480] after:absolute after:inset-x-0 after:-bottom-3 after:h-0.5 aria-pressed:after:bg-current",
			},
		},
	},
);

export type ToggleGroupOption<V extends string> = {
	value: V;
	label: string;
	icon: IconNode;
};

export type ToggleGroupProps<M, V extends string> = {
	key: string;
	label: string;
	value: NoInfer<V>;
	options: ReadonlyArray<ToggleGroupOption<V>>;
	variant: NonNullable<VariantProps<typeof toggleGroupItemVariants>["variant"]>;
	class?: string | undefined;
	onSelect: (value: V) => M;
};

export function ToggleGroup<M, V extends string>(
	h: Html.H<M>,
	{
		key,
		label,
		value,
		options,
		variant,
		class: className,
		onSelect,
	}: ToggleGroupProps<M, V>,
) {
	return ToggleGroupPrimitive(h, {
		key,
		props: { value: [value], items: options },
		onEmit: ({ value: [pressed = value] }) =>
			options
				.filter((option) => option.value === pressed)
				.map((option) => onSelect(option.value))[0],
		view: (group) =>
			group
				.root(h.div.class(cn(toggleGroupVariants({ variant }), className)))
				.attr("aria-label", label)
				.style({
					"--options": String(options.length),
					"--pressed": String(
						options.findIndex((option) => option.value === value),
					),
				})
				.children(
					options.map((option) =>
						group
							.item({
								element: h.button.class(toggleGroupItemVariants({ variant })),
								value: option.value,
							})
							.attr("type", "button")
							.children(
								Icon(h, { icon: option.icon, class: "size-4" }),
								option.label,
							),
					),
				),
	});
}

import { cva, type VariantProps } from "class-variance-authority";
import type { Html } from "effect/ui/html";
import { Button as ButtonPrimitive } from "effect/ui/kit";
import { cn } from "../lib/cn";

export const buttonVariants = cva(
	"inline-flex w-max shrink-0 cursor-pointer items-center justify-center whitespace-nowrap transition-colors duration-200 disabled:cursor-default",
	{
		variants: {
			variant: {
				default:
					"bg-primary text-primary-foreground hover:bg-primary/92 font-[540]",
				outline:
					"border-foreground/15 bg-foreground/2 text-card-foreground hover:bg-foreground/7 hover:text-accent-foreground border",
				destructive:
					"bg-destructive text-primary-foreground hover:bg-destructive/90 font-[540]",
				ghost: "text-muted-foreground hover:text-accent-foreground",
				link: "text-foreground hover:text-secondary-foreground font-medium",
			},
			size: {
				default:
					"h-11 gap-3 rounded-md px-4 text-sm sm:h-12 sm:px-[21px] sm:text-[15px]",
				sm: "h-[34px] gap-2 rounded-md px-3 text-[13px]",
				icon: "size-8 rounded-md text-base",
				none: "",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

export type ButtonProps<M> = VariantProps<typeof buttonVariants> & {
	class?: string | undefined;
	disabled?: boolean | undefined;
	onPress?: NoInfer<M> | undefined;
};

export function Button<M>(
	h: Html.H<M>,
	{ variant, size, class: className, disabled, onPress }: ButtonProps<M>,
) {
	return ButtonPrimitive(h, { props: { disabled }, onPress }).class(
		cn(buttonVariants({ variant, size }), className),
	);
}

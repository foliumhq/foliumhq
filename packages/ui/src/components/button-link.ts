import type { VariantProps } from "class-variance-authority";
import type { Html } from "effect/ui/html";
import { cn } from "../lib/cn";
import { buttonVariants } from "./button";

export type ButtonLinkProps = VariantProps<typeof buttonVariants> & {
	href: string;
	class?: string | undefined;
};

export function ButtonLink<M>(
	h: Html.H<M>,
	{ href, variant, size, class: className }: ButtonLinkProps,
) {
	return h.a
		.attr("href", href)
		.class(cn(buttonVariants({ variant, size }), className));
}

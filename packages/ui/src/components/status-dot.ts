import { cva, type VariantProps } from "class-variance-authority";
import type { Html } from "effect/ui/html";
import { cn } from "../lib/cn";

const statusDotVariants = cva("inline-block size-1.5 shrink-0 rounded-full", {
	variants: {
		status: {
			online: "bg-success",
			pending: "bg-warning animate-[status-pending_1.15s_ease-in-out_infinite]",
			failed: "bg-destructive",
			idle: "bg-muted-foreground/50",
		},
	},
});

export type StatusDotProps = {
	status: NonNullable<VariantProps<typeof statusDotVariants>["status"]>;
	label?: string | undefined;
	class?: string | undefined;
};

export function StatusDot<M>(
	h: Html.H<M>,
	{ status, label, class: className }: StatusDotProps,
) {
	return h.i
		.class(cn(statusDotVariants({ status }), className))
		.attrs(
			label === undefined
				? { "aria-hidden": "true" }
				: { role: "img", "aria-label": label },
		);
}

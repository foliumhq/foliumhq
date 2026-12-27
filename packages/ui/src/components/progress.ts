import type { Html } from "effect/ui/html";
import { Progress as ProgressPrimitive } from "effect/ui/kit";
import { cn } from "../lib/cn";

export type ProgressProps = {
	key: string;
	label: string;
	value: number;
	max: number;
	class?: string | undefined;
};

export function Progress<M>(
	h: Html.H<M>,
	{ key, label, value, max, class: className }: ProgressProps,
) {
	return ProgressPrimitive(h, {
		key,
		props: { value, max },
		view: (progress) =>
			progress
				.root(h.div.class(cn("h-0.5", className)))
				.attr("aria-label", label)
				.children(
					progress
						.track(h.div.class("h-full"))
						.children(
							progress.indicator(
								h.div.class(
									"bg-success transition-[width] duration-600 ease-(--ease-spring)",
								),
							),
						),
				),
	});
}

import type { Html } from "effect/ui/html";
import type { Server } from "lucide";
import { cn } from "../lib/cn";

export type IconNode = typeof Server;

export type IconProps = {
	icon: IconNode;
	class?: string | undefined;
};

export function Icon<M>(h: Html.H<M>, { icon, class: className }: IconProps) {
	return h.svg
		.class(cn("size-[1.15em] shrink-0", className))
		.attrs({
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(
			icon.map(([tag, attributes]) =>
				h
					.el(tag)
					.attrs(
						Object.fromEntries(
							Object.entries(attributes).map(([name, value]) => [
								name,
								String(value),
							]),
						),
					),
			),
		);
}

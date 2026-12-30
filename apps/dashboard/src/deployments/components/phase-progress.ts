import type { Phase } from "@foliumhq/api/deployment";
import type { Html } from "effect/ui/html";

export type PhaseProgressProps = NonNullable<Phase["received"]>;

export function PhaseProgress<M>(
	h: Html.H<M>,
	{ megabytes, totalMegabytes }: PhaseProgressProps,
) {
	return h.span.class("phase-progress").children(
		h.progress.attrs({
			"aria-label": "Image received",
			value: `${megabytes}`,
			max: `${totalMegabytes}`,
		}),
		h.small(`${megabytes} of ${totalMegabytes} MB`),
	);
}

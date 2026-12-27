import type { Html } from "effect/ui/html";
import { Maximize, Minus, Plus } from "lucide";
import { Button } from "../components/button";
import { Icon } from "../components/icon";
import { cn } from "../lib/cn";

export type FlowControlsProps<M> = {
	class?: string | undefined;
	onZoomIn: M;
	onZoomOut: M;
	onFit: M;
};

export function FlowControls<M>(
	h: Html.H<M>,
	{ class: className, onZoomIn, onZoomOut, onFit }: FlowControlsProps<M>,
) {
	const controls = [
		{ label: "Zoom out", icon: Minus, onPress: onZoomOut },
		{ label: "Zoom in", icon: Plus, onPress: onZoomIn },
		{ label: "Fit to view", icon: Maximize, onPress: onFit },
	];

	return h.div
		.class(
			cn(
				"nopan nowheel bg-panel absolute bottom-2 left-2 flex rounded-lg border",
				className,
			),
		)
		.attrs({ role: "group", "aria-label": "Canvas controls" })
		.children(
			controls.map(({ label, icon, onPress }) =>
				Button(h, { variant: "ghost", size: "icon", class: "size-7", onPress })
					.attrs({ "aria-label": label, title: label })
					.children(Icon(h, { icon, class: "size-3.5" })),
			),
		);
}

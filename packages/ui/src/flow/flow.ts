import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import { AttachFlow, type FlowArgs, type FlowEvent } from "./attach-flow";

export type FlowPaneProps<M> = FlowArgs & {
	onEvent: (event: FlowEvent) => M;
};

export function FlowPane<M>(
	h: Html.H<M>,
	{ onEvent, ...args }: FlowPaneProps<M>,
) {
	return h.div
		.class("flow-pane")
		.attr("data-interaction", args.interaction)
		.onMount(AttachFlow(args).pipe(Mount.map(onEvent)));
}

export function FlowViewport<M>(h: Html.H<M>) {
	return h.div.class("flow-viewport");
}

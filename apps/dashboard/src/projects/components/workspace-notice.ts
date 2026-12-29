import { Button } from "@foliumhq/ui/components/button";
import type { Html } from "effect/ui/html";

export type WorkspaceNoticeProps<M> = {
	notice: string;
	onDismiss: M;
};

export function WorkspaceNotice<M>(
	h: Html.H<M>,
	{ notice, onDismiss }: WorkspaceNoticeProps<M>,
) {
	return h.p
		.key("notice")
		.class("canvas-notice")
		.attr("role", "alert")
		.children(
			notice,
			Button(h, {
				variant: "ghost",
				size: "none",
				onPress: onDismiss,
			}).children("Dismiss"),
		);
}

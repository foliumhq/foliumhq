import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";
import { ArrowLeft, Maximize2, Plus } from "lucide";
import { ServersButton } from "../servers-button";
import { WorkspaceBar } from "../workspace-bar";

export const ExpandRef = Html.ref("ExpandCanvas", "button");

export type CanvasBarProps<M, Title> = {
	organization: { id: string; name: string } | null;
	title: Title;
	serverCount: number;
	isServerNeeded: boolean;
	canAdd: boolean;
	isExpanded: boolean;
	canToggleExpanded: boolean;
	onPressAdd: M;
	onPressServers: M;
	onToggleExpanded: M;
};

export function CanvasBar<M, Title extends View.Children<M>>(
	h: Html.H<M>,
	{
		organization,
		title,
		serverCount,
		isServerNeeded,
		canAdd,
		isExpanded,
		canToggleExpanded,
		onPressAdd,
		onPressServers,
		onToggleExpanded,
	}: CanvasBarProps<M, Title>,
) {
	const expandLabel = isExpanded ? "Back to site" : "Open workspace";

	return WorkspaceBar(h, {
		organization,
		isLinked: isExpanded,
		title: [
			...title,
			h.span
				.class("environment")
				.children(StatusDot(h, { status: "online" }), "Production"),
		],
		actions: [
			ServersButton(h, {
				serverCount,
				isNeeded: isServerNeeded,
				onPress: onPressServers,
			}),
			canAdd &&
				Button(h, {
					variant: "outline",
					size: "sm",
					onPress: onPressAdd,
				}).children(Icon(h, { icon: Plus }), "Add"),
			canToggleExpanded &&
				Button(h, {
					variant: "ghost",
					size: "none",
					class: "expand",
					onPress: onToggleExpanded,
				})
					.ref(ExpandRef)
					.attrs({
						"aria-label": expandLabel,
						title: expandLabel,
						"aria-expanded": `${isExpanded}`,
					})
					.children(Icon(h, { icon: isExpanded ? ArrowLeft : Maximize2 })),
		],
	});
}

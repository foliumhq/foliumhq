import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { Html } from "effect/ui/html";
import { ArrowLeft, Maximize2, Plus, Server } from "lucide";

export const ExpandRef = Html.ref("ExpandCanvas", "button");

export type CanvasBarProps<M> = {
	organization: string;
	project: string;
	serverCount: number;
	canAdd: boolean;
	isExpanded: boolean;
	canToggleExpanded: boolean;
	onPressAdd: M;
	onPressServers: M;
	onToggleExpanded: M;
};

export function CanvasBar<M>(
	h: Html.H<M>,
	{
		organization,
		project,
		serverCount,
		canAdd,
		isExpanded,
		canToggleExpanded,
		onPressAdd,
		onPressServers,
		onToggleExpanded,
	}: CanvasBarProps<M>,
) {
	const expandLabel = isExpanded ? "Back to site" : "Open workspace";

	return h.div.class("workspace-bar").children(
		h.div.class("project-name").children(
			h.img.attrs({
				src: "/assets/folium.svg",
				alt: "",
				width: "21",
				height: "21",
			}),
			h.span.class("organization").children(organization),
			project,
			h.span
				.class("environment")
				.children(StatusDot(h, { status: "online" }), "Production"),
		),
		h.div.class("bar-actions").children(
			Button(h, {
				variant: "ghost",
				size: "none",
				class: "gap-2 text-[13px]",
				onPress: onPressServers,
			}).children(
				Icon(h, { icon: Server }),
				serverCount === 0
					? "Add a server"
					: `${serverCount} ${serverCount === 1 ? "server" : "servers"}`,
			),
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
		),
	);
}

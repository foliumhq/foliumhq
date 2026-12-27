import { Button } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { StatusDot } from "@foliumhq/ui/components/status-dot";
import { ToggleGroup } from "@foliumhq/ui/components/toggle-group";
import { Html } from "effect/ui/html";
import { ArrowLeft, Maximize2, Server, Workflow } from "lucide";
import type { Project } from "#domain/projects/project";
import type { Grouping } from "./grouping";

export const ExpandRef = Html.ref("ExpandWorkspace", "button");

export type WorkspaceBarProps<M> = {
	project: Project;
	grouping: Grouping;
	isExpanded: boolean;
	onSelectGrouping: (grouping: Grouping) => M;
	onToggleExpanded: M;
};

export function WorkspaceBar<M>(
	h: Html.H<M>,
	{
		project,
		grouping,
		isExpanded,
		onSelectGrouping,
		onToggleExpanded,
	}: WorkspaceBarProps<M>,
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
			project.name,
			h.span
				.class("environment")
				.children(StatusDot(h, { status: "online" }), project.environment),
		),
		ToggleGroup(h, {
			key: "grouping",
			label: "Group by",
			variant: "segmented",
			class: "grouping",
			value: grouping,
			options: [
				{ value: "services", label: "Services", icon: Workflow },
				{ value: "servers", label: "Servers", icon: Server },
			],
			onSelect: onSelectGrouping,
		}),
		Button(h, {
			variant: "ghost",
			size: "none",
			class: "expand ml-auto",
			onPress: onToggleExpanded,
		})
			.ref(ExpandRef)
			.attrs({
				"aria-label": expandLabel,
				title: expandLabel,
				"aria-expanded": `${isExpanded}`,
			})
			.children(
				Icon(h, { icon: isExpanded ? ArrowLeft : Maximize2 }),
				isExpanded && h.span("Back to site"),
			),
	);
}

import type { ProjectSummary } from "@foliumhq/api/project";
import type { Html } from "effect/ui/html";
import { AppRoute } from "#routes";
import { ProjectDot } from "./project-dot";
import { ProjectPreview } from "./project-preview";

export type ProjectTileProps = {
	project: ProjectSummary;
};

export function ProjectTile<M>(h: Html.H<M>, { project }: ProjectTileProps) {
	const { id, name, status, detail } = project;

	return h.a
		.key(id)
		.class("project-tile")
		.attr("href", AppRoute.Project.href({ params: { id } }))
		.children(
			h.div
				.style({ viewTransitionName: `project-${id}` })
				.children(ProjectPreview(h, { project })),
			h.div
				.class("project-tile-name")
				.children(ProjectDot(h, { status }), h.span(name), h.small(detail)),
		);
}

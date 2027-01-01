import type { Project } from "@foliumhq/api/project";
import type { Session } from "@foliumhq/api/session";
import { quoteArgument } from "#components/quote-argument";

export function getProjectHandle(
	{ id, name }: Pick<Project, "id" | "name">,
	organizations: Session["organizations"],
) {
	const sameName = organizations
		.flatMap(({ projects }) => projects)
		.filter((project) => project.name === name);
	return sameName.length > 1 ? id : quoteArgument(name);
}

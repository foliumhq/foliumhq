import type { Project } from "@foliumhq/api/project";
import type { Session } from "@foliumhq/api/session";

const quote = (name: string) =>
	/^[\w.-]+$/.test(name) ? name : `'${name.replaceAll("'", String.raw`'\''`)}'`;

export function getProjectHandle(
	{ id, name }: Pick<Project, "id" | "name">,
	organizations: Session["organizations"],
) {
	const sameName = organizations
		.flatMap(({ projects }) => projects)
		.filter((project) => project.name === name);
	return sameName.length > 1 ? id : quote(name);
}

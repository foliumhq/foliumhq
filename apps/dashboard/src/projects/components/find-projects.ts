import type { ProjectSummary } from "@foliumhq/api/project";

export function findProjects(
	projects: ReadonlyArray<ProjectSummary>,
	search: string,
) {
	const wanted = search.trim().toLowerCase();
	return projects.filter(({ name }) => name.toLowerCase().includes(wanted));
}

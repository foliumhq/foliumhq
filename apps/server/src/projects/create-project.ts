import { parseRepo } from "@foliumhq/api/parse-repo";
import { pickFreeName } from "@foliumhq/api/pick-free-name";
import type { ProjectStart } from "@foliumhq/api/project";
import { Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { projects } from "../db/project-tables";
import { addDatabase } from "./add-database";
import { deployRepo } from "./deploy-repo";
import { checkMember } from "./find-owned";

const getName = (start: ProjectStart) => {
	switch (start._tag) {
		case "Repo":
			return parseRepo(start.repo)?.repo.split("/")[1] ?? start.repo;
		case "Database":
			return start.engine;
		case "Empty":
			return start.name;
	}
};

export const createProject = Effect.fn("createProject")(function* (
	organizationId: string,
	start: ProjectStart,
) {
	const db = yield* Writer;
	yield* checkMember(organizationId);
	const existing = yield* db
		.select({ name: projects.name })
		.from(projects)
		.where(eq(projects.organizationId, organizationId));
	const names = existing.map(({ name }) => name);
	const [project] = yield* db
		.insert(projects)
		.values({ organizationId, name: pickFreeName(getName(start), names) })
		.returning({ projectId: projects.id });
	if (project === undefined) return yield* Effect.die("No project was saved");
	const { projectId } = project;
	if (start._tag === "Repo") yield* deployRepo(projectId, start.repo);
	if (start._tag === "Database") yield* addDatabase(projectId, start.engine);
	return { projectId };
});

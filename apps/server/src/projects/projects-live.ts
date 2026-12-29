import { NotFound } from "@foliumhq/api/not-found";
import { ProjectsRpc } from "@foliumhq/api/project";
import { summarizeProject } from "@foliumhq/api/summarize-project";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { imports } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { checkPerson } from "../deletion/check-person";
import { deleteServices } from "../deletion/delete-services";
import { restoreService } from "../deletion/restore-service";
import { startDeployment } from "../deployments/start-deployment";
import { addDatabase } from "./add-database";
import { addService } from "./add-service";
import { createProject } from "./create-project";
import { deployRepo } from "./deploy-repo";
import { editVariables } from "./edit-variables";
import {
	checkMember,
	findDeletedService,
	findProject,
	findService,
} from "./find-owned";
import { parseVariables } from "./parse-variables";
import { readProjects } from "./read-projects";
import { saveSettings } from "./save-settings";
import { saveVariables } from "./save-variables";

export const ProjectsLive = LiveHandlers.toLayer(ProjectsRpc)({
	Project: Effect.fn("Project")(function* ({ projectId }) {
		const [project] = yield* readProjects([yield* findProject(projectId)]);
		if (project === undefined) return yield* Effect.die("No project was read");
		return project;
	}),
	Projects: Effect.fn("Projects")(function* ({ organizationId }) {
		const db = yield* Reader;
		yield* checkMember(organizationId);
		const found = yield* db
			.select()
			.from(projects)
			.where(eq(projects.organizationId, organizationId))
			.orderBy(asc(projects.createdAt));
		const read = yield* readProjects(found);
		return read.map(summarizeProject);
	}),
	CreateProject: ({ organizationId, start }) =>
		createProject(organizationId, start),
	RenameProject: Effect.fn("RenameProject")(function* ({ projectId, name }) {
		const db = yield* Writer;
		const { organizationId } = yield* findProject(projectId);
		const [sameName] = yield* db
			.select()
			.from(projects)
			.where(
				and(
					eq(projects.organizationId, organizationId),
					eq(projects.name, name),
					ne(projects.id, projectId),
				),
			);
		if (sameName !== undefined) {
			return yield* new Unavailable({
				message: `You already have a project called ${name}`,
			});
		}
		yield* db.update(projects).set({ name }).where(eq(projects.id, projectId));
	}),
	DeleteProject: Effect.fn("DeleteProject")(function* ({ projectId }) {
		const db = yield* Writer;
		yield* findProject(projectId);
		yield* db.delete(projects).where(eq(projects.id, projectId));
	}),
	DeployRepo: Effect.fn("DeployRepo")(function* ({ projectId, repo }) {
		yield* findProject(projectId);
		return yield* deployRepo(projectId, repo);
	}),
	RemoveImport: Effect.fn("RemoveImport")(function* ({ importId: id }) {
		const db = yield* Writer;
		const [found] = yield* db.select().from(imports).where(eq(imports.id, id));
		if (found === undefined) {
			return yield* new NotFound({ entity: "import", id });
		}
		yield* findProject(found.projectId).pipe(
			Effect.mapError(() => new NotFound({ entity: "import", id })),
		);
		yield* db.delete(imports).where(eq(imports.id, id));
	}),
	AddDatabase: ({ projectId, engine }) => addDatabase(projectId, engine),
	AddImage: Effect.fn("AddImage")(function* ({ projectId, image }) {
		const [name = image] = image.split("/").slice(-1).join().split(/[:@]/);
		return yield* addService({
			projectId,
			name,
			kind: "api",
			source: { _tag: "Image", image },
			port: null,
		});
	}),
	SetPlacement: Effect.fn("SetPlacement")(function* ({
		serviceId,
		placement: { isAutomatic, serverIds },
	}) {
		const db = yield* Writer;
		const service = yield* findService(serviceId);
		const isSameServer =
			serverIds.length === service.serverIds.length &&
			serverIds.every((id) => service.serverIds.includes(id));
		const isUnchanged =
			isAutomatic === service.isPlacementAutomatic &&
			(isAutomatic || isSameServer);
		if (isUnchanged) return { hasChanged: false };

		const [current] = service.serverIds;
		const isLeaving = current !== undefined && !serverIds.includes(current);
		const hasData = service.volumePath !== null;
		if (hasData && isLeaving && !isAutomatic) {
			return yield* new Unavailable({
				message:
					"Moving a database isn’t ready yet. Its data would stay behind",
			});
		}
		yield* db
			.update(services)
			.set({
				isPlacementAutomatic: isAutomatic,
				serverIds: hasData && isLeaving ? service.serverIds : [...serverIds],
			})
			.where(eq(services.id, serviceId));
		yield* startDeployment(serviceId);
		return { hasChanged: true };
	}),
	SetSettings: Effect.fn("SetSettings")(function* ({
		serviceId,
		settings,
		branch,
	}) {
		return yield* saveSettings(yield* findService(serviceId), settings, branch);
	}),
	Variables: Effect.fn("Variables")(function* ({ serviceId }) {
		const { variables } = yield* findService(serviceId);
		return variables;
	}),
	VariableList: Effect.fn("VariableList")(function* ({ serviceId }) {
		const { variables } = yield* findService(serviceId);
		return Object.entries(parseVariables(variables)).map(([name, value]) => ({
			name,
			value,
		}));
	}),
	SetVariables: Effect.fn("SetVariables")(function* ({ serviceId, variables }) {
		return yield* saveVariables(yield* findService(serviceId), variables);
	}),
	EditVariables: Effect.fn("EditVariables")(function* ({
		serviceId,
		set,
		remove,
	}) {
		const service = yield* findService(serviceId);
		const variables = yield* editVariables(service.variables, set, remove);
		return yield* saveVariables(service, variables);
	}),
	MoveService: Effect.fn("MoveService")(function* ({ serviceId, position }) {
		const db = yield* Writer;
		yield* findService(serviceId);
		yield* db.update(services).set(position).where(eq(services.id, serviceId));
	}),
	DeletedServices: Effect.fn("DeletedServices")(function* ({ projectId }) {
		const db = yield* Reader;
		yield* findProject(projectId);
		const rows = yield* db
			.select()
			.from(services)
			.where(
				and(
					eq(services.projectId, projectId),
					gt(services.purgeAt, sql`now()`),
				),
			)
			.orderBy(asc(services.purgeAt));
		return rows.flatMap(({ purgeAt, ...service }) =>
			purgeAt === null
				? []
				: [{ ...service, purgeAt: DateTime.fromDateUnsafe(purgeAt) }],
		);
	}),
	DeleteService: Effect.fn("DeleteService")(function* ({ serviceId }) {
		yield* findService(serviceId);
		yield* deleteServices([serviceId]);
	}),
	RestoreService: Effect.fn("RestoreService")(function* ({ serviceId }) {
		return yield* restoreService(yield* findDeletedService(serviceId));
	}),
	PurgeService: Effect.fn("PurgeService")(function* ({ serviceId }) {
		const db = yield* Writer;
		yield* checkPerson();
		yield* findDeletedService(serviceId);
		yield* db
			.update(services)
			.set({ purgeAt: sql`now()` })
			.where(eq(services.id, serviceId));
	}),
});

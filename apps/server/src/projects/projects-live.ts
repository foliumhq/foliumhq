import { NotFound } from "@foliumhq/api/not-found";
import { getImageName } from "@foliumhq/api/parse-image";
import { ProjectsRpc } from "@foliumhq/api/project";
import { summarizeProject } from "@foliumhq/api/summarize-project";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { removeCache } from "../builds/remove-cache";
import { imports } from "../db/deploy-tables";
import { projects, services, variableScans } from "../db/project-tables";
import { checkPerson } from "../deletion/check-person";
import { deleteServices } from "../deletion/delete-services";
import { restoreService } from "../deletion/restore-service";
import { placeDeployments } from "../deployments/place-deployments";
import { redeployCurrent } from "../deployments/redeploy-current";
import { holdAddresses } from "../domains/hold-addresses";
import { addDatabase } from "./add-database";
import { addService } from "./add-service";
import { checkChange } from "./check-change";
import { connectDatabase } from "./connect-database";
import { createProject } from "./create-project";
import { deployRepo } from "./deploy-repo";
import { editVariables } from "./edit-variables";
import { findCircle } from "./find-circle";
import {
	checkMember,
	checkServers,
	findDeletedService,
	findProject,
	findService,
} from "./find-owned";
import { parseVariables } from "./parse-variables";
import { canMove, findProjectServices } from "./prepare-service";
import { readProjects } from "./read-projects";
import { getOfferedNames, toReference } from "./resolve-variables";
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
		const removed = yield* db
			.select({ serviceId: services.id })
			.from(services)
			.where(eq(services.projectId, projectId));
		yield* holdAddresses(eq(projects.id, projectId));
		yield* db.delete(projects).where(eq(projects.id, projectId));
		yield* Effect.forEach(removed, removeCache.schedule, { discard: true });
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
	AddImage: ({ projectId, image }) =>
		addService({
			projectId,
			name: getImageName(image),
			kind: "api",
			source: { _tag: "Image", image },
			port: null,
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
		yield* checkServers(service.projectId, serverIds);

		const [current] = service.serverIds;
		const isLeaving = current !== undefined && !serverIds.includes(current);
		const hasData = service.volumePath !== null;
		if (hasData && isLeaving && !isAutomatic) {
			return yield* new Unavailable({
				message:
					`Moving a service with a volume isn’t ready yet. The files of ${service.name} would stay behind`,
			});
		}
		const placement = {
			isPlacementAutomatic: isAutomatic,
			serverIds: hasData && isLeaving ? service.serverIds : [...serverIds],
		};
		const before = yield* findProjectServices(service.projectId);
		const { circle } = yield* findCircle(service, before);
		const together = isAutomatic ? [] : circle.filter(canMove);
		const moved = [
			{ ...service, ...placement },
			...together.map((other) => ({ ...other, serverIds: [...serverIds] })),
		];
		yield* checkChange(before, moved);
		for (const { id, isPlacementAutomatic, serverIds } of moved) {
			yield* db
				.update(services)
				.set({ isPlacementAutomatic, serverIds })
				.where(eq(services.id, id));
		}
		for (const { id } of moved) yield* redeployCurrent(id);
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
	References: Effect.fn("References")(function* ({ serviceId }) {
		const { projectId } = yield* findService(serviceId);
		const project = yield* findProjectServices(projectId);
		const others = project.filter(({ id }) => id !== serviceId);
		return others
			.toSorted(
				(a, b) => Number(b.kind === "database") - Number(a.kind === "database"),
			)
			.flatMap((service) =>
				getOfferedNames(service).map((variable) => ({
					service: service.name,
					variable,
					reference: toReference(service.name, variable),
				})),
			);
	}),
	Suggestions: Effect.fn("Suggestions")(function* ({ serviceId }) {
		const db = yield* Reader;
		const { source, variables } = yield* findService(serviceId);
		const [scan] = yield* db
			.select()
			.from(variableScans)
			.where(eq(variableScans.serviceId, serviceId));
		if (scan === undefined || source._tag !== "Repo") return [];
		const { found, sha } = scan;
		const saved = parseVariables(variables);
		return found
			.filter(({ name }) => !Object.hasOwn(saved, name))
			.map(({ name, path, line }) => ({
				name,
				place: `${path}:${line}`,
				url: `https://github.com/${source.repo}/blob/${sha}/${encodeURI(path)}#L${line}`,
			}));
	}),
	ConnectDatabase: ({ serviceId, databaseId }) =>
		connectDatabase(serviceId, databaseId),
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
				: [
						{
							...service,
							hasVolume: service.volumePath !== null,
							purgeAt: DateTime.fromDateUnsafe(purgeAt),
						},
					],
		);
	}),
	DeleteService: Effect.fn("DeleteService")(function* ({ serviceId }) {
		const { projectId } = yield* findService(serviceId);
		const { organizationId } = yield* findProject(projectId);
		yield* deleteServices([serviceId]);
		yield* placeDeployments(organizationId);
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

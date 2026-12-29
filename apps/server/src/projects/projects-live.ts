import { NotFound } from "@foliumhq/api/not-found";
import { parseRepo } from "@foliumhq/api/parse-repo";
import { ProjectsRpc } from "@foliumhq/api/project";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import {
	and,
	asc,
	eq,
	getTableColumns,
	gt,
	isNotNull,
	isNull,
	sql,
} from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { imports, servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { previews } from "../db/preview-tables";
import { connections, services } from "../db/project-tables";
import { checkPerson } from "../deletion/check-person";
import { deleteServices } from "../deletion/delete-services";
import { restoreService } from "../deletion/restore-service";
import { findLatestDeployments } from "../deployments/find-latest";
import { startDeployment } from "../deployments/start-deployment";
import { checkCanBuild } from "../repos/check-can-build";
import { readRepo } from "../repos/read-repo";
import { addService } from "./add-service";
import { editVariables } from "./edit-variables";
import { findDeletedService, findProject, findService } from "./find-owned";
import { saveVariables } from "./save-variables";

const databases = {
	postgres: {
		version: "18",
		port: 5432,
		volumePath: "/var/lib/postgresql",
		passwordVariable: "POSTGRES_PASSWORD",
	},
	redis: {
		version: "8",
		port: 6379,
		volumePath: "/data",
		passwordVariable: "REDIS_PASSWORD",
	},
};

export const ProjectsLive = LiveHandlers.toLayer(ProjectsRpc)({
	Project: Effect.fn("Project")(function* ({ projectId }) {
		const db = yield* Reader;
		const project = yield* findProject(projectId);
		const rows = yield* db
			.select()
			.from(services)
			.where(and(eq(services.projectId, projectId), isNull(services.purgeAt)))
			.orderBy(asc(services.createdAt));
		const links = yield* db
			.select(getTableColumns(connections))
			.from(connections)
			.innerJoin(services, eq(services.id, connections.from))
			.where(eq(services.projectId, projectId));
		const addresses = yield* db
			.select({ ...getTableColumns(domains), address: servers.address })
			.from(domains)
			.innerJoin(services, eq(services.id, domains.serviceId))
			.leftJoin(servers, eq(servers.id, domains.serverId))
			.where(eq(services.projectId, projectId))
			.orderBy(asc(domains.createdAt));
		const pictures = yield* db
			.select({
				serviceId: previews.serviceId,
				url: sql<string>`'/api/previews/' || ${previews.serviceId} || '?v=' || ${previews.deploymentId}`,
			})
			.from(previews)
			.innerJoin(services, eq(services.id, previews.serviceId))
			.where(and(eq(services.projectId, projectId), isNotNull(previews.image)));
		const latest = yield* findLatestDeployments(projectId);
		const reading = yield* db
			.select()
			.from(imports)
			.where(eq(imports.projectId, projectId))
			.orderBy(asc(imports.createdAt));

		return {
			...project,
			services: rows.map(
				({ column, row, isPlacementAutomatic, serverIds, ...service }) => ({
					...service,
					position: { column, row },
					placement: { isAutomatic: isPlacementAutomatic, serverIds },
					domains: addresses
						.filter(({ serviceId }) => serviceId === service.id)
						.map(({ address, ...domain }) => ({
							...domain,
							dnsHost: null,
							records:
								domain.isFolium || address === null
									? []
									: [{ type: "A" as const, name: domain.name, value: address }],
						})),
					deployment:
						latest.find(({ serviceId }) => serviceId === service.id) ?? null,
					previewUrl:
						pictures.find(({ serviceId }) => serviceId === service.id)?.url ??
						null,
				}),
			),
			connections: links.filter((link) =>
				[link.from, link.to].every((end) => rows.some(({ id }) => id === end)),
			),
			imports: reading,
		};
	}),
	DeployRepo: Effect.fn("DeployRepo")(function* ({ projectId, repo: input }) {
		const db = yield* Writer;
		yield* findProject(projectId);
		yield* checkCanBuild();
		const parsed = parseRepo(input);
		if (parsed === undefined) {
			return yield* new Unavailable({
				message: "Type a repo as owner/name, or paste its GitHub address",
			});
		}
		const { repo, directory } = parsed;
		const [started] = yield* db
			.insert(imports)
			.values({ projectId, repo })
			.returning({ importId: imports.id });
		if (started === undefined) return yield* Effect.die("No import was saved");
		const { importId } = started;
		yield* readRepo.schedule({ importId, projectId, repo, directory });
		return { importId };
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
	AddDatabase: Effect.fn("AddDatabase")(function* ({ projectId, engine }) {
		const { version, port, volumePath, passwordVariable } = databases[engine];
		const password = SecureRandom.randomHexUnsafe(24);
		return yield* addService({
			projectId,
			name: engine,
			kind: "database",
			source: { _tag: "Database", engine, version },
			port,
			volumePath,
			environment: { [passwordVariable]: password },
		});
	}),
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
	Variables: Effect.fn("Variables")(function* ({ serviceId }) {
		const { variables } = yield* findService(serviceId);
		return variables;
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

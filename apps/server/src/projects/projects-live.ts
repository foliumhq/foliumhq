import { ProjectsRpc } from "@foliumhq/api/project";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { asc, eq, getTableColumns } from "drizzle-orm";
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { connections, services } from "../db/project-tables";
import { findLatestDeployments } from "../deployments/find-latest";
import { startDeployment } from "../deployments/start-deployment";
import { addService } from "./add-service";
import { findProject, findService } from "./find-owned";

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
			.where(eq(services.projectId, projectId))
			.orderBy(asc(services.createdAt));
		const links = yield* db
			.select(getTableColumns(connections))
			.from(connections)
			.innerJoin(services, eq(services.id, connections.from))
			.where(eq(services.projectId, projectId));
		const latest = yield* findLatestDeployments(projectId);

		return {
			...project,
			services: rows.map(
				({ column, row, isPlacementAutomatic, serverIds, ...service }) => ({
					...service,
					position: { column, row },
					placement: { isAutomatic: isPlacementAutomatic, serverIds },
					domains: [],
					deployment:
						latest.find(({ serviceId }) => serviceId === service.id) ?? null,
				}),
			),
			connections: links,
			imports: [],
		};
	}),
	DeployRepo: () =>
		new Unavailable({ message: "Deploying a repo isn’t ready yet" }),
	AddDatabase: Effect.fn("AddDatabase")(function* ({ projectId, engine }) {
		const { version, port, volumePath, passwordVariable } = databases[engine];
		const password = SecureRandom.randomHexUnsafe(24);
		yield* addService({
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
		yield* addService({
			projectId,
			name,
			kind: "api",
			source: { _tag: "Image", image },
			port: null,
		});
	}),
	SetPlacement: Effect.fn("SetPlacement")(function* ({ serviceId, placement }) {
		const db = yield* Writer;
		yield* findService(serviceId);
		yield* db
			.update(services)
			.set({
				isPlacementAutomatic: placement.isAutomatic,
				serverIds: [...placement.serverIds],
			})
			.where(eq(services.id, serviceId));
		yield* startDeployment(serviceId);
	}),
	MoveService: Effect.fn("MoveService")(function* ({ serviceId, position }) {
		const db = yield* Writer;
		yield* findService(serviceId);
		yield* db.update(services).set(position).where(eq(services.id, serviceId));
	}),
});

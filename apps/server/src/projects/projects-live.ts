import { ProjectsRpc } from "@foliumhq/api/project";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { asc, eq, getTableColumns } from "drizzle-orm";
import { Effect } from "effect";
import { connections, services } from "../db/project-tables";
import { addService } from "./add-service";
import { findProject, findService } from "./find-owned";

const databases = {
	postgres: { version: "18", port: 5432 },
	redis: { version: "8", port: 6379 },
};

export const LiveProjectsRpc = ProjectsRpc.omit("DeployRepo", "SetPlacement");

export const ProjectsLive = LiveHandlers.toLayer(LiveProjectsRpc)({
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

		return {
			...project,
			services: rows.map(
				({ column, row, isPlacementAutomatic, ...service }) => ({
					...service,
					position: { column, row },
					placement: { isAutomatic: isPlacementAutomatic, serverIds: [] },
					domains: [],
					deployment: null,
				}),
			),
			connections: links,
			imports: [],
		};
	}),
	AddDatabase: Effect.fn("AddDatabase")(function* ({ projectId, engine }) {
		const { version, port } = databases[engine];
		yield* addService({
			projectId,
			name: engine,
			kind: "database",
			source: { _tag: "Database", engine, version },
			port,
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
	MoveService: Effect.fn("MoveService")(function* ({ serviceId, position }) {
		const db = yield* Writer;
		yield* findService(serviceId);
		yield* db.update(services).set(position).where(eq(services.id, serviceId));
	}),
});

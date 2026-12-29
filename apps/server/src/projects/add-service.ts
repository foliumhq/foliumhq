import type { ServiceKind, ServiceSource } from "@foliumhq/api/project";
import { Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { services } from "../db/project-tables";
import { startDeployment } from "../deployments/start-deployment";
import { clearFailedImports } from "./clear-failed-imports";
import { findProject } from "./find-owned";
import { getFreeName } from "./get-free-name";

type NewService = {
	readonly projectId: string;
	readonly name: string;
	readonly kind: ServiceKind;
	readonly source: ServiceSource;
	readonly port: number | null;
	readonly environment?: Record<string, string>;
	readonly volumePath?: string;
};

export const addService = Effect.fn("addService")(function* ({
	projectId,
	name,
	...values
}: NewService) {
	const db = yield* Writer;
	yield* findProject(projectId);
	yield* clearFailedImports(projectId);
	const existing = yield* db
		.select({ column: services.column })
		.from(services)
		.where(eq(services.projectId, projectId));

	const [service] = yield* db
		.insert(services)
		.values({
			...values,
			projectId,
			name: yield* getFreeName(projectId, name),
			column: Math.max(-1, ...existing.map(({ column }) => column)) + 1,
			row: 0,
		})
		.returning({ id: services.id });
	if (service === undefined) return yield* Effect.die("No service was saved");
	yield* startDeployment(service.id);
	return { serviceId: service.id };
});

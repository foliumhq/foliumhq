import type { ServiceKind, ServiceSource } from "@foliumhq/api/project";
import { Writer } from "@foliumhq/live/live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { services } from "../db/project-tables";
import { findProject } from "./find-owned";

type NewService = {
	readonly projectId: string;
	readonly name: string;
	readonly kind: ServiceKind;
	readonly source: ServiceSource;
	readonly port: number | null;
};

export const addService = Effect.fn("addService")(function* ({
	projectId,
	name,
	...service
}: NewService) {
	const db = yield* Writer;
	yield* findProject(projectId);
	const existing = yield* db
		.select({ name: services.name, column: services.column })
		.from(services)
		.where(eq(services.projectId, projectId));

	const names = existing.map((other) => other.name);
	const suffixes = names.map((_, index) => `${name}-${index + 2}`);
	const freeName = [name, ...suffixes].find((free) => !names.includes(free));
	yield* db.insert(services).values({
		...service,
		projectId,
		name: freeName ?? name,
		column: Math.max(-1, ...existing.map(({ column }) => column)) + 1,
		row: 0,
	});
});

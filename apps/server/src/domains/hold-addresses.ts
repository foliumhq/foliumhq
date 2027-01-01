import { Writer } from "@foliumhq/live/live";
import { and, eq, type SQL } from "drizzle-orm";
import { Effect } from "effect";
import { domains, removedAddresses } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";

export const holdAddresses = Effect.fn("holdAddresses")(function* (
	condition: SQL | undefined,
) {
	const db = yield* Writer;
	const held = yield* db
		.select({ name: domains.name, organizationId: projects.organizationId })
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(and(eq(domains.isFolium, true), condition));
	if (held.length === 0) return;
	yield* db.insert(removedAddresses).values(held);
});

export const takeBackAddress = Effect.fn("takeBackAddress")(function* (
	name: string,
	organizationId: string,
) {
	const db = yield* Writer;
	const taken = yield* db
		.delete(removedAddresses)
		.where(
			and(
				eq(removedAddresses.name, name),
				eq(removedAddresses.organizationId, organizationId),
			),
		)
		.returning();
	return taken.length > 0;
});

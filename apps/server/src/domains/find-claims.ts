import { Reader } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";

export const findClaims = Effect.fn("findClaims")(function* (name: string) {
	const db = yield* Reader;
	return yield* db
		.select({
			id: domains.id,
			status: domains.status,
			organizationId: projects.organizationId,
		})
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(
			and(
				eq(domains.name, name),
				eq(domains.isFolium, false),
				isNull(services.purgeAt),
			),
		);
});

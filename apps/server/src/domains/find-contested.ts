import { Reader } from "@foliumhq/live/live";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { Effect } from "effect";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";

export const findContested = Effect.fn("findContested")(function* (
	organizationId: string,
	names: ReadonlyArray<string>,
) {
	const db = yield* Reader;
	const claims = yield* db
		.select({ name: domains.name })
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(
			and(
				inArray(domains.name, names),
				eq(domains.isFolium, false),
				ne(projects.organizationId, organizationId),
				isNull(services.purgeAt),
			),
		);
	return claims.map(({ name }) => name);
});

import { Reader } from "@foliumhq/live/live";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";

export const findClaims = Effect.fn("findClaims")(function* (
	names: ReadonlyArray<string>,
) {
	const db = yield* Reader;
	return yield* db
		.select({
			id: domains.id,
			name: domains.name,
			status: domains.status,
			organizationId: projects.organizationId,
		})
		.from(domains)
		.innerJoin(services, eq(services.id, domains.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(
			and(
				inArray(domains.name, names),
				eq(domains.isFolium, false),
				isNull(services.purgeAt),
			),
		);
});

type Claim = Effect.Success<ReturnType<typeof findClaims>>[number];

export const isContested = (
	claims: ReadonlyArray<Claim>,
	name: string,
	organizationId: string,
) =>
	claims.some(
		(claim) => claim.name === name && claim.organizationId !== organizationId,
	);

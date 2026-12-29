import { Reader } from "@foliumhq/live/live";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { resolveVariables, type StoredService } from "./resolve-variables";

export const findServerName = Effect.fn("findServerName")(function* (
	id: string,
) {
	const db = yield* Reader;
	const [server] = yield* db.select().from(servers).where(eq(servers.id, id));
	return server?.name ?? "another server";
});

export const findProjectServices = Effect.fn("findProjectServices")(function* (
	projectId: string,
) {
	const db = yield* Reader;
	return yield* db
		.select()
		.from(services)
		.where(and(eq(services.projectId, projectId), isNull(services.purgeAt)))
		.orderBy(asc(services.createdAt));
});

export const canMove = ({
	isPlacementAutomatic,
	serverIds,
	volumePath,
}: StoredService) =>
	isPlacementAutomatic && (volumePath === null || serverIds.length === 0);

const findHome = Effect.fn("findHome")(function* (
	service: StoredService,
	used: ReadonlyArray<StoredService>,
) {
	const placed = used.flatMap(({ name, serverIds: [serverId] }) =>
		serverId === undefined ? [] : [{ name, serverId }],
	);
	const [first] = placed;
	if (first === undefined) return { homeId: null, error: null };

	const { name, serverIds } = service;
	const home = yield* findServerName(first.serverId);
	const apart = placed.find(({ serverId }) => serverId !== first.serverId);
	if (apart !== undefined) {
		const other = yield* findServerName(apart.serverId);
		return {
			homeId: null,
			error: `${name} uses ${first.name} on ${home} and ${apart.name} on ${other}. Services on different servers can’t reach each other yet`,
		};
	}
	if (!canMove(service) && !serverIds.includes(first.serverId)) {
		return {
			homeId: null,
			error: `${name} uses ${first.name}, which is on ${home}. Services on different servers can’t reach each other yet, so ${name} has to run on ${home} too`,
		};
	}
	return { homeId: first.serverId, error: null };
});

export const prepareService = Effect.fn("prepareService")(function* (
	service: StoredService,
	project: ReadonlyArray<StoredService>,
) {
	const { variables, used, error } = yield* resolveVariables(
		service,
		project,
	).pipe(
		Effect.map((resolved) => ({ ...resolved, error: null })),
		Effect.catchTag("Unavailable", ({ message }) =>
			Effect.succeed({ variables: null, used: [], error: message }),
		),
	);
	if (error !== null) return { variables, used, homeId: null, error };
	return { variables, used, ...(yield* findHome(service, used)) };
});

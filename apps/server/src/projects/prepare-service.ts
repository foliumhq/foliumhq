import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader } from "@foliumhq/live/live";
import { asc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { resolveVariables, type StoredService } from "./resolve-variables";

const findServerName = Effect.fn("findServerName")(function* (id: string) {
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
		.where(eq(services.projectId, projectId))
		.orderBy(asc(services.createdAt));
});

export const canMove = ({
	isPlacementAutomatic,
	serverIds,
	volumePath,
}: StoredService) =>
	isPlacementAutomatic && (volumePath === null || serverIds.length === 0);

const prepareService = Effect.fn("prepareService")(function* (
	service: StoredService,
	project: ReadonlyArray<StoredService>,
) {
	const { variables, used } = yield* resolveVariables(service, project);
	const placed = used.flatMap(({ name, serverIds: [serverId] }) =>
		serverId === undefined ? [] : [{ name, serverId }],
	);
	const [first] = placed;
	if (first === undefined) return { variables, used, homeId: null };

	const { name, serverIds } = service;
	const apart = placed.find(({ serverId }) => serverId !== first.serverId);
	if (apart !== undefined) {
		return yield* new Unavailable({
			message: `${name} uses ${first.name} on ${yield* findServerName(first.serverId)} and ${apart.name} on ${yield* findServerName(apart.serverId)}. Services on different servers can’t reach each other yet`,
		});
	}
	if (!canMove(service) && !serverIds.includes(first.serverId)) {
		const home = yield* findServerName(first.serverId);
		return yield* new Unavailable({
			message: `${name} uses ${first.name}, which is on ${home}. Services on different servers can’t reach each other yet, so ${name} has to run on ${home} too`,
		});
	}
	return { variables, used, homeId: first.serverId };
});

export const tryPrepareService = (
	service: StoredService,
	project: ReadonlyArray<StoredService>,
) =>
	prepareService(service, project).pipe(
		Effect.map((prepared) => ({ ...prepared, error: null })),
		Effect.catchTag("Unavailable", ({ message }) =>
			Effect.succeed({
				variables: null,
				used: [],
				homeId: null,
				error: message,
			}),
		),
	);

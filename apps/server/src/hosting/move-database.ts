import type { DatabaseHost } from "@foliumhq/api/hosting";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { ServerConfig } from "../config";
import { deployments, servers } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { findProject, findService } from "../projects/find-owned";
import { createHostedDatabase } from "./create-hosted-database";
import { findAccount } from "./host-accounts";
import { isHosted } from "./is-hosted";

const DAEMON_THAT_MOVES_DATABASES = 1;

export const moveDatabase = Effect.fn("moveDatabase")(function* (
	serviceId: string,
	host: DatabaseHost,
) {
	const db = yield* Writer;
	const service = yield* findService(serviceId);
	const { name, source, projectId } = service;
	const { planetScale, publicUrl } = yield* Effect.orDie(ServerConfig);
	if (Option.isNone(planetScale)) {
		return yield* new Unavailable({
			message: "This Folium isn’t set up for PlanetScale yet",
		});
	}
	if (source._tag !== "Database" || source.engine !== "postgres") {
		return yield* new Unavailable({
			message: `PlanetScale runs Postgres, and ${name} isn’t one`,
		});
	}
	const [current] = yield* db
		.select()
		.from(hostings)
		.where(eq(hostings.serviceId, serviceId));
	if (isHosted(service) || (current && current.status !== "failed")) {
		return yield* new Unavailable({
			message: `${name} is already moving or on PlanetScale`,
		});
	}
	const [serving] = yield* db
		.select()
		.from(deployments)
		.where(
			and(eq(deployments.serviceId, serviceId), eq(deployments.status, "live")),
		);
	if (serving === undefined || serving.serverId === null) {
		return yield* new Unavailable({
			message: `${name} has to be running before it can move`,
		});
	}

	const [server] = yield* db
		.select()
		.from(servers)
		.where(eq(servers.id, serving.serverId));
	if (server === undefined || server.status !== "online") {
		return yield* new Unavailable({
			message: `${name} has to be running before it can move`,
		});
	}
	if (server.daemonVersion < DAEMON_THAT_MOVES_DATABASES) {
		return yield* new Unavailable({
			message: `${server.name} runs an older Folium. Run the install command on it again, then move ${name}`,
		});
	}

	const { organizationId, name: projectName } = yield* findProject(projectId);
	if ((yield* findAccount(organizationId)) === undefined) {
		return {
			authorizeUrl: new URL(
				`/api/planetscale/connect?service=${serviceId}`,
				publicUrl,
			).href,
		};
	}

	const moveId = SecureRandom.randomHexUnsafe(16);
	const newName = `${projectName}-${name}-${serviceId.slice(0, 6)}`
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, "-")
		.replace(/^-/, "");
	const database = current?.database ?? newName;
	const values = {
		host,
		moveId,
		database,
		status: "creating",
		oldServerId: serving.serverId,
		error: null,
	} as const;
	yield* db
		.insert(hostings)
		.values({ serviceId, ...values })
		.onConflictDoUpdate({ target: hostings.serviceId, set: values });
	yield* createHostedDatabase.schedule({
		moveId,
		organizationId,
		database,
		knownUrl: current?.connectionUrl ?? null,
	});
	return { authorizeUrl: null };
});

export const cancelMove = Effect.fn("cancelMove")(function* (
	serviceId: string,
) {
	const db = yield* Writer;
	yield* findService(serviceId);
	const isMoving = eq(hostings.serviceId, serviceId);
	yield* db
		.update(hostings)
		.set({ status: "cancelling" })
		.where(and(isMoving, eq(hostings.status, "copying")));
	yield* db
		.update(hostings)
		.set({ status: "failed", error: null })
		.where(and(isMoving, inArray(hostings.status, ["creating", "failed"])));
});

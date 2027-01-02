import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { ServerOffersRpc, ServersRpc } from "@foliumhq/api/server";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import {
	and,
	arrayContains,
	asc,
	eq,
	getTableColumns,
	gt,
	isNotNull,
	isNull,
	ne,
	type SQL,
	sql,
} from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { hasServerRoom } from "../billing/has-server-room";
import { ServerConfig } from "../config";
import { hashToken } from "../daemon/hash-token";
import { members } from "../db/auth-tables";
import { installTokens, networkChecks, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { checkPerson } from "../deletion/check-person";
import { deleteServer } from "../deletion/delete-server";
import { isOnServer } from "../deletion/is-on-server";
import { restoreServer } from "../deletion/restore-server";
import { connectServers } from "../network/connect-servers";
import { findLinks } from "../network/find-links";
import { findRefused } from "../network/find-refused";
import { checkMember } from "../projects/find-owned";
import { findProjectServices } from "../projects/prepare-service";
import { resolveVariables } from "../projects/resolve-variables";

const findServer = Effect.fn("findServer")(function* (
	id: string,
	condition: SQL,
) {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	const [server] = yield* db
		.select(getTableColumns(servers))
		.from(servers)
		.innerJoin(members, eq(members.organizationId, servers.organizationId))
		.where(and(eq(servers.id, id), eq(members.userId, user.id), condition));
	if (server === undefined) {
		return yield* new NotFound({ entity: "server", id });
	}
	return server;
});

const isActive = isNull(servers.purgeAt);
const isRestorable = gt(servers.purgeAt, sql`now()`);

export const ServersLive = LiveHandlers.toLayer(ServersRpc)({
	Servers: Effect.fn("Servers")(function* ({ organizationId }) {
		const db = yield* Reader;
		yield* checkMember(organizationId);
		return yield* db
			.select()
			.from(servers)
			.where(and(eq(servers.organizationId, organizationId), isActive))
			.orderBy(asc(servers.createdAt));
	}),
	CreateServer: () =>
		new Unavailable({ message: "Creating a server isn’t ready yet" }),
	CreateInstallCommand: Effect.fn("CreateInstallCommand")(function* ({
		organizationId,
		refusedId = "",
	}) {
		const db = yield* Writer;
		yield* checkMember(organizationId);
		const [refused] = yield* db
			.select()
			.from(networkChecks)
			.where(
				and(
					eq(networkChecks.id, refusedId),
					eq(networkChecks.organizationId, organizationId),
				),
			);
		const { apiUrl } = yield* ServerConfig.pipe(Effect.orDie);
		const token = SecureRandom.randomHexUnsafe(24);
		yield* db.insert(installTokens).values({
			tokenHash: hashToken(token),
			organizationId,
			replaces: refused?.tokenHash,
			expiresAt: sql`now() + interval '1 day'`,
		});
		return {
			command: `curl -fsSL ${apiUrl.origin}/install | sh -s -- ${token}`,
			hasRoom: yield* hasServerRoom(organizationId),
		};
	}),
	RenameServer: Effect.fn("RenameServer")(function* ({
		serverId,
		name: input,
	}) {
		const db = yield* Writer;
		const { organizationId } = yield* findServer(serverId, isActive);
		const name = input.trim();
		if (name === "" || name.length > 63) {
			return yield* new Unavailable({
				message: "Type a name with 1 to 63 characters",
			});
		}
		const namesakes = yield* db
			.select()
			.from(servers)
			.where(
				and(
					eq(servers.organizationId, organizationId),
					eq(servers.name, name),
					isActive,
					ne(servers.id, serverId),
				),
			);
		if (namesakes.length > 0) {
			return yield* new Unavailable({
				message: `You already have a server called ${name}`,
			});
		}
		yield* db.update(servers).set({ name }).where(eq(servers.id, serverId));
	}),
	ServerServices: Effect.fn("ServerServices")(function* ({ serverId }) {
		const db = yield* Reader;
		const { organizationId } = yield* findServer(serverId, isActive);
		const others = yield* db
			.select()
			.from(servers)
			.where(
				and(
					eq(servers.organizationId, organizationId),
					ne(servers.id, serverId),
					eq(servers.status, "online"),
				),
			);
		const hosted = yield* db
			.select({
				service: getTableColumns(services),
				project: projects.name,
			})
			.from(services)
			.innerJoin(projects, eq(projects.id, services.projectId))
			.where(and(yield* isOnServer(serverId), isNull(services.purgeAt)))
			.orderBy(asc(services.createdAt));
		const deletedIds = hosted.flatMap(({ service: { id, volumePath } }) =>
			volumePath === null ? [] : [id],
		);
		return yield* Effect.forEach(
			hosted,
			Effect.fnUntraced(function* ({ service, project }) {
				const { id, name, kind, projectId } = service;
				if (deletedIds.includes(id)) {
					return { id, name, kind, project, outcome: "deleted" as const };
				}
				const all = yield* findProjectServices(projectId);
				const kept = all.filter((other) => !deletedIds.includes(other.id));
				const canStart = yield* resolveVariables(service, kept).pipe(
					Effect.isSuccess,
				);
				const place = others.length > 0 ? "moves" : "waits";
				return {
					id,
					name,
					kind,
					project,
					outcome: canStart ? place : "stops",
				} as const;
			}),
		);
	}),
	ServerLinks: Effect.fn("ServerLinks")(function* ({ organizationId }) {
		yield* checkMember(organizationId);
		return yield* findLinks(organizationId);
	}),
	ConnectServers: Effect.fn("ConnectServers")(function* ({
		serverId,
		otherId,
	}) {
		const server = yield* findServer(serverId, isActive);
		const other = yield* findServer(otherId, isActive);
		if (server.organizationId !== other.organizationId) {
			return yield* new NotFound({ entity: "server", id: otherId });
		}
		if (serverId === otherId) {
			return yield* new Unavailable({ message: "Pick two different servers" });
		}
		const outdated = [server, other].find(({ router }) => router === null);
		if (outdated !== undefined) {
			return yield* new Unavailable({
				message: `Update ${outdated.name} first: run the install command on it again`,
			});
		}
		yield* connectServers(serverId, otherId);
	}),
	RefusedServers: Effect.fn("RefusedServers")(function* ({ organizationId }) {
		yield* checkMember(organizationId);
		return yield* findRefused(organizationId);
	}),
	DeletedServers: Effect.fn("DeletedServers")(function* ({ organizationId }) {
		const db = yield* Reader;
		yield* checkMember(organizationId);
		const rows = yield* db
			.select()
			.from(servers)
			.where(and(eq(servers.organizationId, organizationId), isRestorable))
			.orderBy(asc(servers.purgeAt));
		return rows.flatMap(({ purgeAt, ...server }) =>
			purgeAt === null
				? []
				: [{ ...server, purgeAt: DateTime.fromDateUnsafe(purgeAt) }],
		);
	}),
	DeleteServer: Effect.fn("DeleteServer")(function* ({ serverId }) {
		yield* deleteServer(yield* findServer(serverId, isActive));
	}),
	RestoreServer: Effect.fn("RestoreServer")(function* ({ serverId }) {
		const { organizationId } = yield* findServer(serverId, isRestorable);
		if (!(yield* hasServerRoom(organizationId))) {
			return yield* new Unavailable({
				message: "Your plan has no room for this server. Change plans first",
			});
		}
		yield* restoreServer(serverId);
	}),
	PurgeServer: Effect.fn("PurgeServer")(function* ({ serverId }) {
		const db = yield* Writer;
		yield* checkPerson();
		yield* findServer(serverId, isRestorable);
		yield* db
			.update(services)
			.set({ purgeAt: sql`now()` })
			.where(
				and(
					arrayContains(services.serverIds, [serverId]),
					isNotNull(services.purgeAt),
				),
			);
		yield* db
			.update(servers)
			.set({ purgeAt: sql`now()` })
			.where(eq(servers.id, serverId));
	}),
});

export const ServerOffersLive = ServerOffersRpc.toLayer({
	ServerOffers: () => Effect.succeed([]),
});

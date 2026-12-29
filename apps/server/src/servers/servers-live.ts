import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { ServerOffersRpc, ServersRpc } from "@foliumhq/api/server";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, asc, eq, getTableColumns, ne, sql } from "drizzle-orm";
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { ServerConfig } from "../config";
import { hashToken } from "../daemon/hash-token";
import { members } from "../db/auth-tables";
import { installTokens, servers } from "../db/deploy-tables";

const checkMember = Effect.fn("checkMember")(function* (id: string) {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	const [member] = yield* db
		.select()
		.from(members)
		.where(and(eq(members.organizationId, id), eq(members.userId, user.id)));
	if (member === undefined) {
		return yield* new NotFound({ entity: "organization", id });
	}
});

const findServer = Effect.fn("findServer")(function* (id: string) {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	const [server] = yield* db
		.select(getTableColumns(servers))
		.from(servers)
		.innerJoin(members, eq(members.organizationId, servers.organizationId))
		.where(and(eq(servers.id, id), eq(members.userId, user.id)));
	if (server === undefined) {
		return yield* new NotFound({ entity: "server", id });
	}
	return server;
});

export const ServersLive = LiveHandlers.toLayer(ServersRpc)({
	Servers: Effect.fn("Servers")(function* ({ organizationId }) {
		const db = yield* Reader;
		yield* checkMember(organizationId);
		return yield* db
			.select()
			.from(servers)
			.where(eq(servers.organizationId, organizationId))
			.orderBy(asc(servers.createdAt));
	}),
	CreateServer: () =>
		new Unavailable({ message: "Creating a server isn’t ready yet" }),
	CreateInstallCommand: Effect.fn("CreateInstallCommand")(function* ({
		organizationId,
	}) {
		const db = yield* Writer;
		yield* checkMember(organizationId);
		const { apiUrl } = yield* ServerConfig.pipe(Effect.orDie);
		const token = SecureRandom.randomHexUnsafe(24);
		yield* db.insert(installTokens).values({
			tokenHash: hashToken(token),
			organizationId,
			expiresAt: sql`now() + interval '1 day'`,
		});
		return {
			command: `curl -fsSL ${apiUrl.origin}/install | sh -s -- ${token}`,
		};
	}),
	RenameServer: Effect.fn("RenameServer")(function* ({
		serverId,
		name: input,
	}) {
		const db = yield* Writer;
		const { organizationId } = yield* findServer(serverId);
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
});

export const ServerOffersLive = ServerOffersRpc.toLayer({
	ServerOffers: () => Effect.succeed([]),
});

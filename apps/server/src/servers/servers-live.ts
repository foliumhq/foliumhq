import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { ServerOffersRpc, ServersRpc } from "@foliumhq/api/server";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, asc, eq, sql } from "drizzle-orm";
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
});

export const ServerOffersLive = ServerOffersRpc.toLayer({
	ServerOffers: () => Effect.succeed([]),
});

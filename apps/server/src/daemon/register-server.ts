import { Writer } from "@foliumhq/live/live";
import { and, eq, gt, sql } from "drizzle-orm";
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { installTokens, servers } from "../db/deploy-tables";
import { TokenExpired } from "./daemon-api";
import { hashToken } from "./hash-token";
import type { Registration } from "./protocol";

export const registerServer = Effect.fn("registerServer")(function* ({
	token,
	hostname,
	cpus,
	memoryMegabytes,
}: Registration) {
	const db = yield* Writer;
	const [used] = yield* db
		.delete(installTokens)
		.where(
			and(
				eq(installTokens.tokenHash, hashToken(token)),
				gt(installTokens.expiresAt, sql`now()`),
			),
		)
		.returning();
	if (used === undefined) return yield* new TokenExpired();

	const credential = SecureRandom.randomHexUnsafe(24);
	const [server] = yield* db
		.insert(servers)
		.values({
			organizationId: used.organizationId,
			name: hostname,
			specs: `${cpus} vCPU · ${Math.round(memoryMegabytes / 1024)} GB`,
			status: "connecting",
			credentialHash: hashToken(credential),
		})
		.returning();
	if (server === undefined) return yield* Effect.die("No server was saved");
	return { serverId: server.id, credential };
});

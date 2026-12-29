import { Writer } from "@foliumhq/live/live";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { installTokens, servers } from "../db/deploy-tables";
import { TokenExpired } from "./daemon-api";
import { hashToken } from "./hash-token";
import type { Registration } from "./protocol";

export const registerServer = Effect.fn("registerServer")(function* ({
	token,
	credential,
	hostname,
	cpus,
	memoryMegabytes,
	previousCredentialHash = "",
}: Registration) {
	const db = yield* Writer;
	const credentialHash = hashToken(credential);
	const registered = yield* db
		.select()
		.from(servers)
		.where(eq(servers.credentialHash, credentialHash));
	if (registered.length > 0) return;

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

	const { organizationId } = used;
	const machine = {
		specs: `${cpus} vCPU · ${Math.round(memoryMegabytes / 1024)} GB`,
		status: "connecting" as const,
		credentialHash,
	};
	const known = yield* db
		.update(servers)
		.set({ ...machine, purgeAt: null })
		.where(
			and(
				eq(servers.organizationId, organizationId),
				eq(servers.credentialHash, previousCredentialHash),
				or(isNull(servers.purgeAt), gt(servers.purgeAt, sql`now()`)),
			),
		)
		.returning();
	if (known.length > 0) return;
	yield* db
		.insert(servers)
		.values({ ...machine, organizationId, name: hostname });
});

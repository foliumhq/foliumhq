import { Writer } from "@foliumhq/live/live";
import { and, eq, gt, sql } from "drizzle-orm";
import { Effect } from "effect";
import { installTokens, servers } from "../db/deploy-tables";
import { checkHostname } from "../servers/check-hostname";
import { describeHost } from "../servers/describe-host";
import { getFreeServerName } from "../servers/get-free-server-name";
import { TokenExpired } from "./daemon-api";
import { hashToken } from "./hash-token";
import type { Registration } from "./protocol";

export const registerServer = Effect.fn("registerServer")(function* ({
	token,
	credential,
	hostname,
	vendor,
	cpus,
	memoryMegabytes,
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
	const { label, hostName, provider, isUnnamed } = describeHost({
		hostname,
		vendor,
	});
	const name = yield* getFreeServerName(
		organizationId,
		isUnnamed ? hostName : label,
	);
	const [server] = yield* db
		.insert(servers)
		.values({
			organizationId,
			name,
			provider,
			specs: `${cpus} vCPU · ${Math.round(memoryMegabytes / 1024)} GB`,
			status: "connecting",
			credentialHash,
		})
		.returning({ id: servers.id });
	if (server === undefined) return yield* Effect.die("No server was saved");

	if (isUnnamed) return;
	yield* checkHostname.schedule({
		serverId: server.id,
		hostname: label,
		name,
		hostName,
	});
});

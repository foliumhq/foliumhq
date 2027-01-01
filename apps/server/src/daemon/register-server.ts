import { Writer } from "@foliumhq/live/live";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { hasServerRoom } from "../billing/has-server-room";
import { installTokens, servers } from "../db/deploy-tables";
import { restoreServer } from "../deletion/restore-server";
import { checkHostname } from "../servers/check-hostname";
import { describeHost } from "../servers/describe-host";
import { getFreeServerName } from "../servers/get-free-server-name";
import { ServerLimitReached, TokenExpired } from "./daemon-api";
import { hashToken } from "./hash-token";
import type { Registration } from "./protocol";

export const registerServer = Effect.fn("registerServer")(function* ({
	token,
	credential,
	hostname,
	vendor,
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
	const specs = `${cpus} vCPU · ${Math.round(memoryMegabytes / 1024)} GB`;
	const [known] = yield* db
		.update(servers)
		.set({ specs, vendor, status: "connecting", credentialHash })
		.where(
			and(
				eq(servers.organizationId, organizationId),
				eq(servers.credentialHash, previousCredentialHash),
				or(isNull(servers.purgeAt), gt(servers.purgeAt, sql`now()`)),
			),
		)
		.returning();
	if (known !== undefined && known.purgeAt === null) return;
	if (!(yield* hasServerRoom(organizationId))) {
		const [elsewhere] = yield* db
			.select()
			.from(servers)
			.where(
				and(
					eq(servers.credentialHash, previousCredentialHash),
					isNull(servers.purgeAt),
				),
			);
		return yield* elsewhere === undefined
			? new ServerLimitReached()
			: new TokenExpired();
	}
	if (known !== undefined) {
		yield* Effect.orDie(restoreServer(known.id));
		return;
	}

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
			vendor,
			specs,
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

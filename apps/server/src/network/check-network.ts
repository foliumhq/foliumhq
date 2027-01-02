import { CONNECTION_HELP_URL } from "@foliumhq/api/server";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { TokenExpired } from "../daemon/daemon-api";
import { hashToken } from "../daemon/hash-token";
import type { NetworkCheck } from "../daemon/protocol";
import { installTokens, networkChecks, servers } from "../db/deploy-tables";
import { findRouter, type Router } from "./find-router";
import { hasDiscovery } from "./has-discovery";
import { keepKnown } from "./save-router";

const problems: Partial<Record<Router, string>> = {
	"changing-port":
		"This server wasn’t added: it needs a public IP. Give it one, then run the install command again",
	"blocks-udp":
		"This server wasn’t added: its network blocks UDP. Allow outgoing UDP, then run the install command again",
};

const findOwner = Effect.fn("findOwner")(function* ({
	token,
	previousCredentialHash = "",
}: NetworkCheck) {
	const db = yield* Reader;
	const [invited] = yield* db
		.select({ organizationId: installTokens.organizationId })
		.from(installTokens)
		.where(
			and(
				eq(installTokens.tokenHash, hashToken(token)),
				gt(installTokens.expiresAt, sql`now()`),
			),
		);
	const [known] = yield* db
		.select({ id: servers.id, organizationId: servers.organizationId })
		.from(servers)
		.where(
			and(
				eq(servers.credentialHash, previousCredentialHash),
				invited && eq(servers.organizationId, invited.organizationId),
				or(isNull(servers.purgeAt), gt(servers.purgeAt, sql`now()`)),
			),
		);
	const organizationId = invited?.organizationId ?? known?.organizationId;
	if (organizationId === undefined) return yield* new TokenExpired();
	return { organizationId, serverId: known?.id ?? null };
});

const describe = (
	{ answers }: NetworkCheck,
	router: Router,
	problem: string | null,
) => {
	const ports = Object.values(answers).flatMap(
		(endpoint) => endpoint?.split(":")[1] ?? [],
	);
	const reasons: Record<Router, string> = {
		"stable-port": `its router used port ${ports[0]} for every destination`,
		"changing-port": `its router used port ${ports[0]} for one destination and ${ports[1]} for another`,
		"blocks-udp": "nothing it sent over UDP got an answer, but Folium got one",
		unknown: `${ports.length} of ${Object.keys(answers).length} discovery points answered it`,
	};
	const result = problem === null ? "allowed" : "refused";
	return {
		result: router === "unknown" ? "unknown" : result,
		ports: ports.join(", "),
		explanation: reasons[router],
	};
};

export const checkNetwork = Effect.fn("checkNetwork")(function* (
	check: NetworkCheck,
) {
	const live = yield* Live;
	const { token, hostname, vendor, address, answers } = check;
	const { organizationId, serverId } = yield* live.read(findOwner(check));
	const seen = findRouter(answers);
	const isOutage = seen === "blocks-udp" && !(yield* hasDiscovery());
	const router = isOutage ? "unknown" : seen;
	const problem = serverId === null ? (problems[router] ?? null) : null;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db.insert(networkChecks).values({
				organizationId,
				tokenHash: hashToken(token),
				hostname,
				vendor,
				address,
				router,
				problem,
				answers,
			});
			const replaced = db
				.select({ tokenHash: installTokens.replaces })
				.from(installTokens)
				.where(eq(installTokens.tokenHash, hashToken(token)));
			yield* db
				.delete(installTokens)
				.where(inArray(installTokens.tokenHash, replaced));
			if (serverId === null) return;
			yield* db
				.update(servers)
				.set({ vendor, router: keepKnown(router) })
				.where(eq(servers.id, serverId));
		}),
	);

	const { result, ports, explanation } = describe(check, router, problem);
	const [seenAt] = Object.values(answers).flatMap(
		(endpoint) => endpoint?.split(":")[0] ?? [],
	);
	const publicAddress = address ?? seenAt ?? "unknown";
	const fields = {
		"network.result": result,
		"network.reason": router,
		"network.explanation": explanation,
		"network.address": publicAddress,
		"network.cloud": vendor ?? "unknown",
		"network.ports": ports,
		"network.isKnownServer": serverId !== null,
	};
	yield* Effect.annotateCurrentSpan(fields);
	if (result !== "allowed") {
		const name = `${publicAddress} (${vendor ?? "unknown cloud"})`;
		const outcome =
			result === "refused" ? "isn’t supported" : "couldn’t be checked";
		yield* Effect.logWarning(`${name} ${outcome}: ${explanation}`).pipe(
			Effect.annotateLogs(fields),
		);
	}
	return {
		problem:
			problem === null
				? null
				: `${problem}\nLearn more: ${CONNECTION_HELP_URL}`,
	};
});

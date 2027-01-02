import type { RefusedServer } from "@foliumhq/api/server";
import { Reader } from "@foliumhq/live/live";
import { and, asc, eq, gt, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { installTokens, networkChecks } from "../db/deploy-tables";
import { describeHost } from "../servers/describe-host";
import { getCloud } from "./get-cloud";

export const findRefused = Effect.fn("findRefused")(function* (
	organizationId: string,
) {
	const db = yield* Reader;
	const later = alias(networkChecks, "later");
	const retries = db
		.select()
		.from(later)
		.where(
			and(
				eq(later.organizationId, organizationId),
				gt(later.createdAt, networkChecks.createdAt),
				or(
					eq(later.tokenHash, networkChecks.tokenHash),
					eq(later.hostname, networkChecks.hostname),
				),
			),
		);
	const latest = yield* db
		.select({
			id: networkChecks.id,
			hostname: networkChecks.hostname,
			vendor: networkChecks.vendor,
			router: networkChecks.router,
			problem: networkChecks.problem,
		})
		.from(networkChecks)
		.innerJoin(
			installTokens,
			eq(installTokens.tokenHash, networkChecks.tokenHash),
		)
		.where(
			and(
				eq(networkChecks.organizationId, organizationId),
				gt(installTokens.expiresAt, sql`now()`),
				notExists(retries),
			),
		)
		.orderBy(asc(networkChecks.createdAt));
	return latest.flatMap(
		({
			id,
			hostname,
			vendor,
			router,
			problem,
		}): ReadonlyArray<RefusedServer> => {
			if (problem === null) return [];
			const { label, provider } = describeHost({
				hostname,
				vendor: vendor ?? undefined,
			});
			return [
				{
					id,
					name: label,
					message: problem.replace("This server", () => label),
					cloud: getCloud({ provider, vendor }),
					fix: router === "blocks-udp" ? "allow-udp" : "add-public-ip",
				},
			];
		},
	);
});

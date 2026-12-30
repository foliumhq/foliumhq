import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { services } from "../db/project-tables";
import { repeatEvery } from "../repeat-every";
import { findAddresses } from "./find-addresses";
import { isServedBy } from "./is-served-by";

const findUnfinished = Effect.fn("findUnfinished")(function* () {
	const db = yield* Reader;
	return yield* db
		.select()
		.from(domains)
		.innerJoin(servers, eq(servers.id, domains.serverId))
		.innerJoin(services, eq(services.id, domains.serviceId))
		.where(
			and(
				eq(domains.isFolium, false),
				ne(domains.status, "live"),
				isNotNull(servers.address),
				isNull(services.purgeAt),
			),
		);
});

type Unfinished = Effect.Success<ReturnType<typeof findUnfinished>>[number];

const checkDns = Effect.fn("checkDns")(function* ({
	domains: { id, name, serverId, error },
	servers: { address },
}: Unfinished) {
	const live = yield* Live;
	const found = yield* findAddresses(name).pipe(
		Effect.orElseSucceed((): ReadonlyArray<string> => []),
	);
	const wrong = found.filter((other) => other !== address).sort();
	const isReady = found.length > 0 && wrong.length === 0;
	const problem =
		wrong.length === 0
			? null
			: `It points to ${wrong.join(", ")}. It should only point to ${address}`;
	if (!isReady && problem === error) return;

	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			const isUnchanged = and(
				eq(domains.id, id),
				eq(domains.serverId, serverId ?? ""),
				eq(domains.status, "waiting-dns"),
			);
			if (!isReady) {
				yield* db.update(domains).set({ error: problem }).where(isUnchanged);
				return;
			}
			yield* db
				.update(domains)
				.set({ status: "issuing", error: null, verifiedAt: sql`now()` })
				.where(isUnchanged);
		}),
	);
});

const checkCertificate = Effect.fn("checkCertificate")(function* ({
	domains: { id, name, serverId },
	servers: server,
}: Unfinished) {
	const live = yield* Live;
	const isLive = yield* isServedBy(name, server.id);
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			const isUnchanged = and(
				eq(domains.id, id),
				eq(domains.serverId, serverId ?? ""),
				or(eq(domains.status, "issuing"), eq(domains.status, "failed")),
			);
			if (isLive) {
				const published = yield* db
					.update(domains)
					.set({ status: "live", error: null, publishedAt: sql`now()` })
					.where(isUnchanged)
					.returning();
				if (published.length === 0) return;
				yield* db
					.update(domains)
					.set({ status: "waiting-dns", error: null })
					.where(and(eq(domains.name, name), ne(domains.id, id)));
				return;
			}
			const isLate = and(
				isUnchanged,
				eq(domains.status, "issuing"),
				lt(domains.verifiedAt, sql`now() - interval '5 minutes'`),
			);
			const late = yield* db.select().from(domains).where(isLate);
			if (late.length === 0) return;
			yield* db
				.update(domains)
				.set({
					status: "failed",
					error: `Couldn’t get a certificate. Open ports 80 and 443 on ${server.name}, and this finishes by itself`,
				})
				.where(isLate);
		}),
	);
});

export const DomainChecks = repeatEvery(
	"5 seconds",
	"DomainChecks",
	Effect.flatMap(Live, (live) => live.read(findUnfinished())).pipe(
		Effect.flatMap(
			Effect.forEach(
				(row) =>
					row.domains.status === "waiting-dns"
						? checkDns(row)
						: checkCertificate(row),
				{ concurrency: 10, discard: true },
			),
		),
	),
);

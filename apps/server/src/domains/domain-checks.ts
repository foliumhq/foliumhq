import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { repeatEvery } from "../repeat-every";
import { findAddresses, findTexts } from "./find-addresses";
import { findClaims, isContested } from "./find-claims";
import { getProofName } from "./get-records";
import { getTarget } from "./get-target";
import { isServedBy } from "./is-served-by";

const findUnfinished = Effect.fn("findUnfinished")(function* () {
	const db = yield* Reader;
	return yield* db
		.select()
		.from(domains)
		.innerJoin(servers, eq(servers.id, domains.serverId))
		.innerJoin(services, eq(services.id, domains.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(
			and(
				eq(domains.isFolium, false),
				ne(domains.status, "live"),
				or(eq(domains.isDirect, false), isNotNull(servers.address)),
				isNull(services.purgeAt),
			),
		);
});

type Unfinished = Effect.Success<ReturnType<typeof findUnfinished>>[number];

const getProblem = ({
	wrong,
	target,
	isProven,
	isTaken,
}: {
	readonly wrong: ReadonlyArray<string>;
	readonly target: string | null;
	readonly isProven: boolean;
	readonly isTaken: boolean;
}) => {
	if (wrong.length > 0) {
		return `It points to ${wrong.join(", ")}. It should only point to ${target}`;
	}
	if (isTaken) return "Another of your services already uses this domain";
	return isProven
		? null
		: "Someone else added this domain too. Add the TXT record to show it’s yours, and remove any other TXT record with that name";
};

const checkDns = Effect.fn("checkDns")(function* ({
	domains: { id, name, serverId, isDirect, error },
	servers: { address },
	projects: { organizationId },
}: Unfinished) {
	const live = yield* Live;
	const relay = yield* RelayConfig;
	const target = getTarget({ isDirect, address, relay });
	const found = yield* findAddresses(name).pipe(
		Effect.orElseSucceed((): ReadonlyArray<string> => []),
	);
	const wrong = found.filter((other) => other !== target).sort();
	const pointsHere = found.length > 0 && wrong.length === 0;
	const claims = yield* live.read(findClaims([name]));
	const isTaken = claims.some(
		(claim) =>
			!isDirect &&
			claim.id !== id &&
			claim.organizationId === organizationId &&
			claim.status !== "waiting-dns",
	);
	const needsProof =
		!isDirect && isContested(claims, name, organizationId) && pointsHere;
	const texts = needsProof
		? yield* findTexts(getProofName(name)).pipe(
				Effect.orElseSucceed((): ReadonlyArray<string> => []),
			)
		: [];
	const isProven =
		!needsProof || (texts.length > 0 && texts.every((text) => text === id));
	const isReady = pointsHere && isProven && !isTaken;
	const problem = getProblem({ wrong, target, isProven, isTaken });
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
			if (isDirect) return;
			yield* db
				.update(domains)
				.set({ status: "waiting-dns", error: null })
				.where(and(eq(domains.name, name), ne(domains.id, id)));
		}),
	);
});

const useRelay = Effect.fn("useRelay")(function* (domainId: string) {
	const live = yield* Live;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db
				.update(domains)
				.set({ isDirect: false, status: "waiting-dns", error: null })
				.where(and(eq(domains.id, domainId), ne(domains.status, "live")));
		}),
	);
});

const checkCertificate = Effect.fn("checkCertificate")(function* ({
	domains: { id, name, serverId, isDirect },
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
					error: isDirect
						? `Couldn’t get a certificate. Open ports 80 and 443 on ${server.name}, and this finishes by itself`
						: `Couldn’t get a certificate. Run the install command again on ${server.name}, and this finishes by itself`,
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
				Effect.fnUntraced(function* (row) {
					const relay = yield* RelayConfig;
					const { id, isDirect, status } = row.domains;
					const canUseRelay = isDirect && Option.isSome(relay);
					if (canUseRelay && status !== "issuing") return yield* useRelay(id);
					yield* status === "waiting-dns"
						? checkDns(row)
						: checkCertificate(row);
				}),
				{ concurrency: 10, discard: true },
			),
		),
	),
);

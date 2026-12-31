import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, isNull, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { repeatEvery } from "../repeat-every";
import { findAddresses } from "./find-addresses";
import { findContested } from "./find-contested";
import { getProofName } from "./get-records";
import { getTargets } from "./get-targets";
import { hasProof } from "./has-proof";

const findLive = Effect.fn("findLive")(function* () {
	const db = yield* Reader;
	return yield* db
		.select({
			id: domains.id,
			name: domains.name,
			isDirect: domains.isDirect,
			pointsHere: domains.pointsHere,
			error: domains.error,
			serverId: domains.serverId,
			directServerId: domains.directServerId,
			hasSettled: sql<boolean>`${domains.publishedAt} < now() - interval '1 hour'`,
			organizationId: projects.organizationId,
			address: servers.address,
			closestRelay: servers.closestRelay,
		})
		.from(domains)
		.innerJoin(servers, eq(servers.id, domains.serverId))
		.innerJoin(services, eq(services.id, domains.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(
			and(
				eq(domains.isFolium, false),
				eq(domains.status, "live"),
				isNull(services.purgeAt),
			),
		);
});

type LiveDomain = Effect.Success<ReturnType<typeof findLive>>[number];

const canLeavePorts = Effect.fn("canLeavePorts")(function* ({
	name,
	organizationId,
}: LiveDomain) {
	const live = yield* Live;
	const contested = yield* live.read(findContested(organizationId, [name]));
	return contested.length === 0 || (yield* hasProof(name, organizationId));
});

const checkDirect = Effect.fn("checkDirect")(function* (domain: LiveDomain) {
	const { id, name, serverId, organizationId, isDirect: wasDirect } = domain;
	const live = yield* Live;
	const relay = yield* RelayConfig;
	const found = yield* findAddresses(name);
	const pointsTo = (isDirect: boolean) => {
		const { accepted } = getTargets({ ...domain, isDirect, relay });
		return found.length > 0 && found.every((other) => accepted.includes(other));
	};
	const wantsRelay = wasDirect && Option.isSome(relay) && pointsTo(false);
	const leavesPorts = wantsRelay && (yield* canLeavePorts(domain));
	const error =
		wantsRelay && !leavesPorts
			? `Someone else added this domain too. To show it’s yours, add a TXT record named ${getProofName(name)} with the value ${organizationId}`
			: null;
	const isDirect = wasDirect && !leavesPorts;
	const pointsHere = pointsTo(isDirect);
	const closesPorts = domain.directServerId !== null && domain.hasSettled;
	const isUnchanged =
		pointsHere === domain.pointsHere &&
		error === domain.error &&
		!leavesPorts &&
		!closesPorts;
	if (isUnchanged) return;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db
				.update(domains)
				.set({
					pointsHere,
					isDirect,
					error,
					...(closesPorts && { directServerId: null }),
					...(leavesPorts && {
						directServerId: serverId,
						publishedAt: sql`now()`,
					}),
				})
				.where(eq(domains.id, id));
		}),
	);
});

export const DirectDomains = repeatEvery(
	"30 seconds",
	"DirectDomains",
	Effect.flatMap(Live, (live) => live.read(findLive())).pipe(
		Effect.flatMap(
			Effect.forEach((domain) => Effect.ignore(checkDirect(domain)), {
				concurrency: 10,
				discard: true,
			}),
		),
	),
);

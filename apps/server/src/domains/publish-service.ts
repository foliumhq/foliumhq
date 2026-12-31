import { Writer } from "@foliumhq/live/live";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { RelayConfig, ServerConfig } from "../config";
import { deployments } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { services } from "../db/project-tables";
import { publishDomain } from "./publish-domain";
import { toSubdomain } from "./to-subdomain";

const getFreeAddress = Effect.fn("getFreeAddress")(function* (
	repo: string,
	appsDomain: string,
) {
	const db = yield* Writer;
	const { subdomain, isReserved } = toSubdomain(repo);
	const address = `${subdomain}.${appsDomain}`;
	const taken = yield* db
		.select()
		.from(domains)
		.where(eq(domains.name, address));
	if (taken.length === 0 && !isReserved) return address;
	return `${subdomain}-${SecureRandom.randomHexUnsafe(3)}.${appsDomain}`;
});

const addFoliumAddress = Effect.fn("addFoliumAddress")(function* (
	serviceId: string,
) {
	const db = yield* Writer;
	const { apps } = yield* ServerConfig.pipe(Effect.orDie);
	const [service] = yield* db
		.select()
		.from(services)
		.where(eq(services.id, serviceId));
	if (service?.source._tag !== "Repo") return;
	const existing = yield* db
		.select()
		.from(domains)
		.where(and(eq(domains.serviceId, serviceId), eq(domains.isFolium, true)));
	if (existing.length > 0 || Option.isNone(apps)) return;

	const { kind, name, source } = service;
	const sharesRepo = source.directory !== "" && kind !== "site";
	const label = sharesRepo ? `${source.repo}-${name}` : source.repo;
	yield* db.insert(domains).values({
		serviceId,
		name: yield* getFreeAddress(label, apps.value.domain),
		isFolium: true,
		status: "issuing",
	});
});

const publishFoliumAddress = Effect.fn("publishFoliumAddress")(function* (
	serviceId: string,
	serverId: string,
) {
	const db = yield* Writer;
	const unpublished = yield* db
		.update(domains)
		.set({ serverId, status: "issuing", error: null })
		.where(
			and(
				eq(domains.serviceId, serviceId),
				eq(domains.isFolium, true),
				or(
					eq(domains.status, "failed"),
					isNull(domains.serverId),
					ne(domains.serverId, serverId),
				),
			),
		)
		.returning();
	for (const { id, name } of unpublished) {
		yield* publishDomain.schedule({ domainId: id, serverId, name });
	}
});

export const publishFirstDeploy = Effect.fn("publishFirstDeploy")(function* (
	serviceId: string,
	serverId: string,
) {
	const db = yield* Writer;
	const earlier = yield* db
		.select()
		.from(deployments)
		.where(
			and(
				eq(deployments.serviceId, serviceId),
				inArray(deployments.status, ["live", "replaced"]),
			),
		);
	if (earlier.length === 0) yield* addFoliumAddress(serviceId);
	const isLive = earlier.some(({ status }) => status === "live");
	if (!isLive) yield* publishFoliumAddress(serviceId, serverId);
});

export const publishService = Effect.fn("publishService")(function* (
	serviceId: string,
	serverId: string,
) {
	const db = yield* Writer;
	yield* publishFoliumAddress(serviceId, serverId);
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	const isRelayed = Option.isSome(relay);
	const isProven = and(
		eq(domains.isDirect, false),
		ne(domains.status, "waiting-dns"),
	);
	yield* db
		.update(domains)
		.set({
			serverId,
			isDirect: !isRelayed,
			status: isRelayed
				? sql`case when ${isProven} then 'issuing' else 'waiting-dns' end`
				: "waiting-dns",
			verifiedAt: sql`now()`,
			directServerId: sql`case when ${domains.isDirect} then ${domains.serverId} else ${domains.directServerId} end`,
			error: null,
		})
		.where(
			and(
				eq(domains.serviceId, serviceId),
				eq(domains.isFolium, false),
				or(isNull(domains.serverId), ne(domains.serverId, serverId)),
			),
		);
	const addresses = yield* db
		.select()
		.from(domains)
		.where(eq(domains.serviceId, serviceId));
	return { hasAddress: addresses.length > 0 };
});

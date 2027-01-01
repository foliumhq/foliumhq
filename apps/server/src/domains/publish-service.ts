import { Writer } from "@foliumhq/live/live";
import {
	and,
	eq,
	getTableColumns,
	inArray,
	isNull,
	ne,
	or,
	sql,
} from "drizzle-orm";
import { Effect, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { RelayConfig, ServerConfig } from "../config";
import { deployments } from "../db/deploy-tables";
import { domains, removedAddresses } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { takeBackAddress } from "./hold-addresses";
import { toSubdomain } from "./to-subdomain";

const getFreeAddress = Effect.fn("getFreeAddress")(function* (
	repo: string,
	appsDomain: string,
	organizationId: string,
) {
	const db = yield* Writer;
	const { subdomain, isReserved } = toSubdomain(repo);
	const address = `${subdomain}.${appsDomain}`;
	if (yield* takeBackAddress(address, organizationId)) return address;
	const taken = yield* db
		.select()
		.from(domains)
		.where(eq(domains.name, address));
	const removed = yield* db
		.select()
		.from(removedAddresses)
		.where(eq(removedAddresses.name, address));
	const isFree = taken.length === 0 && removed.length === 0;
	if (isFree && !isReserved) return address;
	return `${subdomain}-${SecureRandom.randomHexUnsafe(3)}.${appsDomain}`;
});

const addFoliumAddress = Effect.fn("addFoliumAddress")(function* (
	serviceId: string,
	deploymentId: string,
) {
	const db = yield* Writer;
	const { apps } = yield* ServerConfig.pipe(Effect.orDie);
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	if (Option.isNone(apps) || Option.isNone(relay)) return;
	const [service] = yield* db
		.select({
			...getTableColumns(services),
			organizationId: projects.organizationId,
		})
		.from(services)
		.innerJoin(projects, eq(projects.id, services.projectId))
		.where(eq(services.id, serviceId));
	if (service?.source._tag !== "Repo") return;
	const existing = yield* db
		.select()
		.from(domains)
		.where(and(eq(domains.serviceId, serviceId), eq(domains.isFolium, true)));
	const earlier = yield* db
		.select()
		.from(deployments)
		.where(
			and(
				eq(deployments.serviceId, serviceId),
				ne(deployments.id, deploymentId),
				inArray(deployments.status, ["live", "replaced"]),
			),
		);
	if (existing.length > 0 || earlier.length > 0) return;

	const { kind, name, source } = service;
	const sharesRepo = source.directory !== "" && kind !== "site";
	const label = sharesRepo ? `${source.repo}-${name}` : source.repo;
	yield* db.insert(domains).values({
		serviceId,
		name: yield* getFreeAddress(
			label,
			apps.value.domain,
			service.organizationId,
		),
		isFolium: true,
		isDirect: false,
		status: "issuing",
	});
});

export const publishService = Effect.fn("publishService")(function* (
	serviceId: string,
	serverId: string,
	deploymentId: string,
) {
	const db = yield* Writer;
	yield* addFoliumAddress(serviceId, deploymentId);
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
				or(isNull(domains.serverId), ne(domains.serverId, serverId)),
			),
		);
	const addresses = yield* db
		.select()
		.from(domains)
		.where(eq(domains.serviceId, serviceId));
	return { hasAddress: addresses.length > 0 };
});

import { DomainsRpc, DomainTaken } from "@foliumhq/api/domain";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig, ServerConfig } from "../config";
import { domains } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { findProjectServers, findService } from "../projects/find-owned";
import { holdAddresses, takeBackAddress } from "./hold-addresses";
import { parseDomain } from "./parse-domain";

export const DomainsLive = LiveHandlers.toLayer(DomainsRpc)({
	AddDomain: Effect.fn("AddDomain")(function* ({ serviceId, name: input }) {
		const db = yield* Writer;
		const { apps } = yield* ServerConfig.pipe(Effect.orDie);
		const relay = yield* RelayConfig.pipe(Effect.orDie);
		const isDirect = Option.isNone(relay);
		const service = yield* findService(serviceId);
		const name = parseDomain(input);
		const isFolium = Option.exists(apps, ({ domain }) =>
			`.${name}`.endsWith(`.${domain}`),
		);
		const isRelay = Option.exists(relay, ({ relays }) =>
			relays.some(({ host }) => host === name),
		);
		const notYours = new Unavailable({
			message: "Type a domain you own, like example.com",
		});
		if (name === undefined || isRelay) return yield* notYours;
		if (service.port === null) {
			return yield* new Unavailable({
				message: "This app has no port to open to the internet",
			});
		}
		const owned = yield* findProjectServers(
			service.projectId,
			service.serverIds,
		);
		const server = owned.find(({ address }) => !isDirect || address !== null);
		if (server === undefined) {
			return yield* new Unavailable({
				message: "Deploy it first, so the domain has a server to point to",
			});
		}

		const { organizationId } = server;
		if (isFolium && !(yield* takeBackAddress(name, organizationId))) {
			return yield* notYours;
		}

		const existing = yield* db
			.select(getTableColumns(domains))
			.from(domains)
			.innerJoin(services, eq(services.id, domains.serviceId))
			.innerJoin(projects, eq(projects.id, services.projectId))
			.where(
				and(
					eq(domains.name, name),
					isDirect
						? eq(domains.serverId, server.id)
						: eq(projects.organizationId, organizationId),
					isNull(services.purgeAt),
				),
			);
		const added = existing.find((domain) => domain.serviceId === serviceId);
		if (added !== undefined) return { domainId: added.id };
		if (existing.length > 0) return yield* new DomainTaken({ domain: name });

		const [domain] = yield* db
			.insert(domains)
			.values({
				serviceId,
				serverId: server.id,
				name,
				isFolium,
				isDirect,
				status: isFolium ? "issuing" : "waiting-dns",
				verifiedAt: isFolium ? sql`now()` : null,
			})
			.returning();
		if (domain === undefined) return yield* Effect.die("No domain was saved");
		return { domainId: domain.id };
	}),
	ConnectDnsHost: () =>
		new Unavailable({ message: "Add the records yourself for now" }),
	RemoveDomain: Effect.fn("RemoveDomain")(function* ({ domainId: id }) {
		const db = yield* Writer;
		const notFound = new NotFound({ entity: "domain", id });
		const [domain] = yield* db.select().from(domains).where(eq(domains.id, id));
		if (domain === undefined) return yield* notFound;
		yield* findService(domain.serviceId).pipe(Effect.mapError(() => notFound));
		yield* holdAddresses(eq(domains.id, id));
		yield* db.delete(domains).where(eq(domains.id, id));
	}),
});

import { DomainsRpc, DomainTaken } from "@foliumhq/api/domain";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import {
	and,
	eq,
	getTableColumns,
	inArray,
	isNotNull,
	isNull,
} from "drizzle-orm";
import { Effect, Option } from "effect";
import { ServerConfig } from "../config";
import { servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { services } from "../db/project-tables";
import { findService } from "../projects/find-owned";
import { parseDomain } from "./parse-domain";

export const DomainsLive = LiveHandlers.toLayer(DomainsRpc)({
	AddDomain: Effect.fn("AddDomain")(function* ({ serviceId, name: input }) {
		const db = yield* Writer;
		const { apps } = yield* ServerConfig.pipe(Effect.orDie);
		const service = yield* findService(serviceId);
		const name = parseDomain(input);
		const isFolium = Option.exists(apps, ({ domain }) =>
			`.${name}`.endsWith(`.${domain}`),
		);
		if (name === undefined || isFolium) {
			return yield* new Unavailable({
				message: "Type a domain you own, like example.com",
			});
		}
		if (service.port === null) {
			return yield* new Unavailable({
				message: "This app has no port to open to the internet",
			});
		}
		const [server] = yield* db
			.select()
			.from(servers)
			.where(
				and(inArray(servers.id, service.serverIds), isNotNull(servers.address)),
			);
		if (server === undefined) {
			return yield* new Unavailable({
				message: "Deploy it first, so the domain has a server to point to",
			});
		}

		const existing = yield* db
			.select(getTableColumns(domains))
			.from(domains)
			.innerJoin(services, eq(services.id, domains.serviceId))
			.where(
				and(
					eq(domains.name, name),
					eq(domains.serverId, server.id),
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
				isFolium: false,
				status: "waiting-dns",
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
		if (domain.isFolium) {
			return yield* new Unavailable({
				message: "The free address stays with the app",
			});
		}
		yield* db.delete(domains).where(eq(domains.id, id));
	}),
});

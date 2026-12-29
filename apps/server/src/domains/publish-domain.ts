import * as Action from "@foliumhq/live/action";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { domains, tunnels } from "../db/domain-tables";
import { Cloudflare } from "./cloudflare";
import { isServedBy } from "./is-served-by";

const PublishedDomain = Schema.Struct({
	domainId: Schema.String,
	serverId: Schema.String,
	name: Schema.String,
});
type PublishedDomain = typeof PublishedDomain.Type;

export const publishDomain = Action.make("PublishDomain", {
	payload: PublishedDomain.fields,
});

const findTunnel = Effect.fn("findTunnel")(function* (serverId: string) {
	const db = yield* Reader;
	const [tunnel] = yield* db
		.select()
		.from(tunnels)
		.where(eq(tunnels.serverId, serverId));
	return tunnel;
});

const findTunnelIds = Effect.fn("findTunnelIds")(function* () {
	const db = yield* Reader;
	const rows = yield* db.select({ id: tunnels.tunnelId }).from(tunnels);
	return rows.map(({ id }) => id);
});

const openTunnel = Effect.fn("openTunnel")(function* (serverId: string) {
	const live = yield* Live;
	const cloudflare = yield* Cloudflare;
	const existing = yield* live.read(findTunnel(serverId));
	if (existing !== undefined) return existing;

	const opened = yield* cloudflare.openTunnel(serverId);
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db
				.insert(tunnels)
				.values({ serverId, ...opened })
				.onConflictDoNothing();
		}),
	);
	return opened;
});

const waitUntilReachable = Effect.fn("waitUntilReachable")(function* (
	name: string,
	serverId: string,
) {
	yield* Effect.replicateEffect(
		isServedBy(name, serverId).pipe(Effect.delay("500 millis")),
		5,
	).pipe(
		Effect.repeat({ until: (answers) => answers.every(Boolean) }),
		Effect.timeout("5 minutes"),
	);
});

const settle = Effect.fn("settleDomain")(function* (
	{ domainId, serverId }: { domainId: string; serverId: string },
	values: PgUpdateSetSource<typeof domains>,
) {
	const db = yield* Writer;
	yield* db
		.update(domains)
		.set(values)
		.where(and(eq(domains.id, domainId), eq(domains.serverId, serverId)));
});

const claimAddress = Effect.fn("claimAddress")(function* (
	domain: PublishedDomain,
) {
	const live = yield* Live;
	const cloudflare = yield* Cloudflare;
	const { tunnelId } = yield* openTunnel(domain.serverId);
	const ownTunnelIds = yield* live.read(findTunnelIds());
	const point = (name: string) =>
		cloudflare
			.pointToTunnel({ name, tunnelId, ownTunnelIds })
			.pipe(Effect.as(name));
	return yield* point(domain.name).pipe(
		Effect.catchTag(
			"AddressTaken",
			Effect.fnUntraced(function* () {
				const suffix = SecureRandom.randomHexUnsafe(3);
				const name = domain.name.replace(".", `-${suffix}.`);
				yield* point(name);
				yield* live.mutation(settle(domain, { name }));
				return name;
			}),
		),
	);
});

export const PublishDomainLive = publishDomain.toLayer({
	run: Effect.fn("PublishDomain")(function* (domain) {
		const name = yield* claimAddress(domain);
		yield* waitUntilReachable(name, domain.serverId).pipe(
			Effect.delay("10 seconds"),
		);
	}),
	onSuccess: (domain) =>
		settle(domain, { status: "live", error: null, publishedAt: sql`now()` }),
	onFailure: (domain) =>
		settle(domain, {
			status: "failed",
			error:
				"The app runs, but its address didn’t answer. Redeploy to try again",
		}),
});

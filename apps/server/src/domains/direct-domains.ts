import { Live, Reader, Writer } from "@foliumhq/live/live";
import { and, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import { servers } from "../db/deploy-tables";
import { domains } from "../db/domain-tables";
import { services } from "../db/project-tables";
import { repeatEvery } from "../repeat-every";
import { findAddresses } from "./find-addresses";

const findLive = Effect.fn("findLive")(function* () {
	const db = yield* Reader;
	return yield* db
		.select({
			id: domains.id,
			name: domains.name,
			pointsHere: domains.pointsHere,
			address: servers.address,
		})
		.from(domains)
		.innerJoin(servers, eq(servers.id, domains.serverId))
		.innerJoin(services, eq(services.id, domains.serviceId))
		.where(
			and(
				eq(domains.isFolium, false),
				eq(domains.status, "live"),
				isNull(services.purgeAt),
			),
		);
});

type LiveDomain = Effect.Success<ReturnType<typeof findLive>>[number];

const checkDirect = Effect.fn("checkDirect")(function* ({
	id,
	name,
	address,
	pointsHere: before,
}: LiveDomain) {
	const live = yield* Live;
	const found = yield* findAddresses(name);
	const pointsHere =
		found.length > 0 && found.every((other) => other === address);
	if (pointsHere === before) return;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db.update(domains).set({ pointsHere }).where(eq(domains.id, id));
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

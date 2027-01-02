import type { CurrentUser } from "@foliumhq/api/auth";
import type { PortProtocol } from "@foliumhq/api/public-port";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import { and, eq, getTableColumns, isNull, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { publicPorts } from "../db/port-tables";
import { services } from "../db/project-tables";

const findFreePort = Effect.fn("findFreePort")(function* (
	protocol: PortProtocol,
) {
	const db = yield* Writer;
	const { rows } = yield* db.execute<{ number: number }>(sql`
		select number from generate_series(20000, 29999) as number
		where not exists (
			select from ${publicPorts}
			where ${publicPorts.protocol} = ${protocol}
			and ${publicPorts.publicPort} = number
		)
		order by random() limit 1`);
	const [free] = rows;
	if (free === undefined) {
		return yield* new Unavailable({
			message: "Folium’s relay has no public ports left",
		});
	}
	return free.number;
});

export const claimPort = Effect.fn("claimPort")(function* ({
	userId,
	...wanted
}: {
	readonly userId: CurrentUser["Service"]["id"];
	readonly organizationId: string;
	readonly serviceId: string;
	readonly protocol: PortProtocol;
	readonly port: number;
	readonly login: string | null;
	readonly password: string | null;
}) {
	const db = yield* Writer;
	const { organizationId, serviceId, protocol, port } = wanted;
	const opened = yield* db
		.select(getTableColumns(publicPorts))
		.from(publicPorts)
		.innerJoin(services, eq(services.id, publicPorts.serviceId))
		.where(
			and(
				eq(publicPorts.organizationId, organizationId),
				isNull(services.purgeAt),
			),
		);
	const existing = opened.find(
		(other) =>
			other.serviceId === serviceId &&
			other.protocol === protocol &&
			other.port === port,
	);
	if (existing !== undefined) return existing;
	if (opened.length >= 20) {
		return yield* new Unavailable({
			message: "You can have up to 20 public ports. Close one first",
		});
	}
	const [closed] = yield* db
		.select()
		.from(publicPorts)
		.where(
			and(
				isNull(publicPorts.serviceId),
				eq(publicPorts.protocol, protocol),
				or(
					eq(publicPorts.organizationId, organizationId),
					and(
						isNull(publicPorts.organizationId),
						eq(publicPorts.userId, userId),
					),
				),
			),
		)
		.limit(1);
	if (closed !== undefined) {
		const reopened = { ...wanted, allowedIps: [], createdAt: sql`now()` };
		yield* db
			.update(publicPorts)
			.set(reopened)
			.where(eq(publicPorts.id, closed.id));
		return { ...closed, ...wanted };
	}

	const held = yield* db.$count(
		publicPorts,
		and(
			eq(publicPorts.organizationId, organizationId),
			eq(publicPorts.protocol, protocol),
		),
	);
	if (held >= 100) {
		return yield* new Unavailable({
			message:
				"Your deleted services still hold their ports. They free up 7 days after you delete a service",
		});
	}
	const publicPort = yield* findFreePort(protocol);
	const [added] = yield* db
		.insert(publicPorts)
		.values({ ...wanted, userId, publicPort })
		.returning();
	if (added === undefined) return yield* Effect.die("No port was saved");
	return added;
});

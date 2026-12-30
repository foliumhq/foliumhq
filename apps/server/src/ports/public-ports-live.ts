import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { type PortProtocol, PublicPortsRpc } from "@foliumhq/api/public-port";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, eq, getTableColumns, isNull, or, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { publicPorts } from "../db/port-tables";
import { services } from "../db/project-tables";
import { findProject, findService } from "../projects/find-owned";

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

export const PublicPortsLive = LiveHandlers.toLayer(PublicPortsRpc)({
	OpenPort: Effect.fn("OpenPort")(function* ({ serviceId, protocol, port }) {
		const db = yield* Writer;
		const user = yield* CurrentUser;
		const relay = yield* RelayConfig.pipe(Effect.orDie);
		const { kind, projectId } = yield* findService(serviceId);
		const { organizationId } = yield* findProject(projectId);
		if (kind === "database") {
			return yield* new Unavailable({ message: "Databases stay private" });
		}
		if (Option.isNone(relay)) {
			return yield* new Unavailable({
				message: "This Folium has no relay, so it can’t open ports",
			});
		}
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
		if (existing !== undefined) return { portId: existing.id };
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
							eq(publicPorts.userId, user.id),
						),
					),
				),
			)
			.limit(1);
		if (closed !== undefined) {
			yield* db
				.update(publicPorts)
				.set({ organizationId, serviceId, port, createdAt: sql`now()` })
				.where(eq(publicPorts.id, closed.id));
			return { portId: closed.id };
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
			.values({
				organizationId,
				userId: user.id,
				serviceId,
				protocol,
				port,
				publicPort,
			})
			.returning();
		if (added === undefined) return yield* Effect.die("No port was saved");
		return { portId: added.id };
	}),
	ClosePort: Effect.fn("ClosePort")(function* ({ portId: id }) {
		const db = yield* Writer;
		const notFound = new NotFound({ entity: "port", id });
		const [open] = yield* db
			.select()
			.from(publicPorts)
			.where(eq(publicPorts.id, id));
		if (open === undefined || open.serviceId === null) return yield* notFound;
		yield* findService(open.serviceId).pipe(Effect.mapError(() => notFound));
		yield* db
			.update(publicPorts)
			.set({ serviceId: null })
			.where(eq(publicPorts.id, id));
	}),
});

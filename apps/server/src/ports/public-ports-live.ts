import { CurrentUser } from "@foliumhq/api/auth";
import { NotFound } from "@foliumhq/api/not-found";
import { PublicPortsRpc } from "@foliumhq/api/public-port";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { RelayConfig } from "../config";
import { publicPorts } from "../db/port-tables";
import { findProject, findService } from "../projects/find-owned";
import { claimPort } from "./claim-port";

export const PublicPortsLive = LiveHandlers.toLayer(PublicPortsRpc)({
	OpenPort: Effect.fn("OpenPort")(function* ({ serviceId, protocol, port }) {
		const user = yield* CurrentUser;
		const relay = yield* RelayConfig.pipe(Effect.orDie);
		const { kind, projectId } = yield* findService(serviceId);
		const { organizationId } = yield* findProject(projectId);
		if (kind === "database") {
			return yield* new Unavailable({
				message: "Databases have their own public access, with TLS and a login",
			});
		}
		if (Option.isNone(relay)) {
			return yield* new Unavailable({
				message: "This Folium has no relay, so it can’t open ports",
			});
		}
		const { id: portId } = yield* claimPort({
			userId: user.id,
			organizationId,
			serviceId,
			protocol,
			port,
			login: null,
			password: null,
		});
		return { portId };
	}),
	ClosePort: Effect.fn("ClosePort")(function* ({ portId: id }) {
		const db = yield* Writer;
		const notFound = new NotFound({ entity: "port", id });
		const [open] = yield* db
			.select()
			.from(publicPorts)
			.where(eq(publicPorts.id, id));
		if (open === undefined || open.serviceId === null || open.login !== null) {
			return yield* notFound;
		}
		yield* findService(open.serviceId).pipe(Effect.mapError(() => notFound));
		yield* db
			.update(publicPorts)
			.set({ serviceId: null })
			.where(eq(publicPorts.id, id));
	}),
});

import { CurrentUser } from "@foliumhq/api/auth";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Reader, Writer } from "@foliumhq/live/live";
import { and, eq, isNotNull } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { RelayConfig } from "../config";
import { publicPorts } from "../db/port-tables";
import { claimPort } from "../ports/claim-port";
import { findProject, findService } from "../projects/find-owned";

export const makeLogin = () => ({
	login: `folium_${SecureRandom.randomHexUnsafe(4)}`,
	password: SecureRandom.randomHexUnsafe(24),
});
type Login = ReturnType<typeof makeLogin>;

const isPublic = (serviceId: string) =>
	and(eq(publicPorts.serviceId, serviceId), isNotNull(publicPorts.login));

const Health = Schema.Struct({ version: Schema.String });

const canServe = Effect.fn("canServe")(
	function* (address: string) {
		const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
		const { version } = yield* http
			.get(`http://${address}/.well-known/folium-relay`)
			.pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(Health)));
		const [major = 0, minor = 0] = version.split(".").map(Number);
		return major > 2 || (major === 2 && minor >= 1);
	},
	Effect.timeout("5 seconds"),
	Effect.orElseSucceed(() => false),
	Effect.provide(FetchHttpClient.layer),
);

export const checkRelay = Effect.gen(function* () {
	const relay = yield* RelayConfig.pipe(Effect.orDie);
	if (Option.isNone(relay)) {
		return yield* new Unavailable({
			message: "This Folium has no relay, so databases stay private",
		});
	}
	const { relays } = relay.value;
	if (relays.some(({ host, address }) => host === address)) {
		return yield* new Unavailable({
			message:
				"Your relay needs a domain before it can get a certificate. Set RELAY_HOST",
		});
	}
	const served = yield* Effect.forEach(
		relays,
		({ address }) => canServe(address),
		{ concurrency: "unbounded" },
	);
	if (served.includes(false)) {
		return yield* new Unavailable({
			message:
				"Folium’s relay can’t serve databases right now. It has to be online and on version 2.1 or newer",
		});
	}
});

export const findAccess = Effect.fn("findAccess")(function* (
	serviceId: string,
) {
	const db = yield* Reader;
	yield* findService(serviceId);
	const [access] = yield* db
		.select()
		.from(publicPorts)
		.where(isPublic(serviceId));
	return access;
});

export const openAccess = Effect.fn("openAccess")(function* (
	serviceId: string,
	login: Login,
) {
	const user = yield* CurrentUser;
	const { projectId, port } = yield* findService(serviceId);
	const { organizationId } = yield* findProject(projectId);
	if (port === null) return yield* Effect.die("A database has a port");
	return yield* claimPort({
		userId: user.id,
		organizationId,
		serviceId,
		protocol: "tcp",
		port,
		...login,
	});
});

export const changeAccess = Effect.fn("changeAccess")(function* (
	serviceId: string,
	change: Partial<typeof publicPorts.$inferInsert>,
) {
	const db = yield* Writer;
	yield* findService(serviceId);
	yield* db.update(publicPorts).set(change).where(isPublic(serviceId));
});

export const changeAllowedIps = Effect.fn("changeAllowedIps")(function* (
	serviceId: string,
	added: ReadonlyArray<string>,
	removed: ReadonlyArray<string>,
) {
	const access = yield* findAccess(serviceId);
	if (access === undefined) {
		return yield* new Unavailable({ message: "Public access is off" });
	}
	const allowed = new Set([...access.allowedIps, ...added]);
	for (const ip of removed) allowed.delete(ip);
	if (allowed.size > 50) {
		return yield* new Unavailable({
			message: "You can allow up to 50 IPs. Use a range instead",
		});
	}
	yield* changeAccess(serviceId, { allowedIps: [...allowed] });
});

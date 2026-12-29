import { Context, Data, Effect, Layer, Option, Schema } from "effect";
import {
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
	type HttpMethod,
} from "effect/http";
import { ServerConfig } from "../config";

class CloudflareMissing extends Data.TaggedError("CloudflareMissing")<{
	readonly message: string;
}> {}

class AddressTaken extends Data.TaggedError("AddressTaken")<{
	readonly message: string;
}> {}

const Zone = Schema.Struct({
	id: Schema.String,
	account: Schema.Struct({ id: Schema.String }),
});
const Item = Schema.Struct({ id: Schema.String });
const DnsRecord = Schema.Struct({ id: Schema.String, content: Schema.String });

const getTunnelAddress = (tunnelId: string) => `${tunnelId}.cfargotunnel.com`;

const make = Effect.gen(function* () {
	const http = (yield* HttpClient.HttpClient).pipe(
		HttpClient.filterStatusOk,
		HttpClient.retryTransient({ times: 3 }),
	);
	const { apps } = yield* ServerConfig;

	const send = Effect.fnUntraced(function* (
		method: HttpMethod.HttpMethod,
		path: string,
		body?: unknown,
	) {
		if (Option.isNone(apps)) {
			return yield* new CloudflareMissing({
				message: "Set APPS_DOMAIN and CLOUDFLARE_API_TOKEN",
			});
		}
		const request = HttpClientRequest.make(method)(
			`https://api.cloudflare.com/client/v4${path}`,
		).pipe(
			HttpClientRequest.bearerToken(apps.value.cloudflareToken),
			body === undefined
				? (request) => request
				: HttpClientRequest.bodyJsonUnsafe(body),
		);
		return yield* http.execute(request);
	});

	const call = Effect.fnUntraced(function* <A>(
		method: HttpMethod.HttpMethod,
		path: string,
		schema: Schema.Codec<A, unknown>,
		body?: unknown,
	) {
		const { result } = yield* send(method, path, body).pipe(
			Effect.flatMap(
				HttpClientResponse.schemaBodyJson(Schema.Struct({ result: schema })),
			),
			Effect.scoped,
			Effect.timeout("15 seconds"),
		);
		return result;
	});

	const findZone = Effect.fnUntraced(function* () {
		const domain = Option.map(apps, (value) => value.domain);
		const query = new URLSearchParams({
			name: Option.getOrElse(domain, () => ""),
		});
		const [zone] = yield* call(
			"GET",
			`/zones?${query.toString()}`,
			Schema.Array(Zone),
		);
		if (zone === undefined) {
			return yield* new CloudflareMissing({
				message: "The Cloudflare token can’t open APPS_DOMAIN",
			});
		}
		return zone;
	});

	const openTunnel = Effect.fn("Cloudflare.openTunnel")(function* (
		serverId: string,
	) {
		const { account } = yield* findZone();
		const path = `/accounts/${account.id}/cfd_tunnel`;
		const name = `folium-${serverId}`;
		const query = new URLSearchParams({ name, is_deleted: "false" });
		const [existing] = yield* call(
			"GET",
			`${path}?${query.toString()}`,
			Schema.Array(Item),
		);
		const { id: tunnelId } =
			existing ??
			(yield* call("POST", path, Item, { name, config_src: "cloudflare" }));
		yield* call("PUT", `${path}/${tunnelId}/configurations`, Schema.Unknown, {
			config: { ingress: [{ service: "http://folium-proxy:8080" }] },
		});
		const token = yield* call(
			"GET",
			`${path}/${tunnelId}/token`,
			Schema.String,
		);
		return { tunnelId, token };
	});

	const pointToTunnel = Effect.fn("Cloudflare.pointToTunnel")(function* ({
		name,
		tunnelId,
		ownTunnelIds,
	}: {
		readonly name: string;
		readonly tunnelId: string;
		readonly ownTunnelIds: ReadonlyArray<string>;
	}) {
		const zone = yield* findZone();
		const path = `/zones/${zone.id}/dns_records`;
		const query = new URLSearchParams({ name });
		const records = yield* call(
			"GET",
			`${path}?${query.toString()}`,
			Schema.Array(DnsRecord),
		);
		const ownAddresses = ownTunnelIds.map(getTunnelAddress);
		if (records.some(({ content }) => !ownAddresses.includes(content))) {
			return yield* new AddressTaken({ message: `${name} is already in use` });
		}
		const [existing] = records;
		const record = {
			type: "CNAME",
			name,
			content: getTunnelAddress(tunnelId),
			proxied: true,
			ttl: 1,
		};
		yield* existing === undefined
			? call("POST", path, Item, record)
			: call("PUT", `${path}/${existing.id}`, Item, record);
	});

	const removeRecords = Effect.fnUntraced(function* (
		zoneId: string,
		filter: Record<string, string>,
		tunnelIds: ReadonlyArray<string>,
	) {
		const path = `/zones/${zoneId}/dns_records`;
		const query = new URLSearchParams({ ...filter, per_page: "1000" });
		const records = yield* call(
			"GET",
			`${path}?${query.toString()}`,
			Schema.Array(DnsRecord),
		);
		const addresses = tunnelIds.map(getTunnelAddress);
		yield* Effect.forEach(
			records.filter(({ content }) => addresses.includes(content)),
			({ id }) => call("DELETE", `${path}/${id}`, Schema.Unknown),
			{ discard: true },
		);
	});

	const removeAddress = Effect.fn("Cloudflare.removeAddress")(function* (
		name: string,
		ownTunnelIds: ReadonlyArray<string>,
	) {
		if (Option.isNone(apps)) return;
		const zone = yield* findZone();
		yield* removeRecords(zone.id, { name }, ownTunnelIds);
	});

	const closeTunnel = Effect.fn("Cloudflare.closeTunnel")(function* (
		tunnelId: string,
	) {
		if (Option.isNone(apps)) return;
		const { id: zoneId, account } = yield* findZone();
		const content = getTunnelAddress(tunnelId);
		yield* removeRecords(zoneId, { content }, [tunnelId]);

		const path = `/accounts/${account.id}/cfd_tunnel`;
		const query = new URLSearchParams({ uuid: tunnelId, is_deleted: "false" });
		const open = yield* call(
			"GET",
			`${path}?${query.toString()}`,
			Schema.Array(Item),
		);
		for (const { id } of open.filter(({ id }) => id === tunnelId)) {
			yield* call("DELETE", `${path}/${id}/connections`, Schema.Unknown);
			yield* call("DELETE", `${path}/${id}`, Schema.Unknown);
		}
	});

	const takeScreenshot = Effect.fn("Cloudflare.takeScreenshot")(function* (
		url: string,
	) {
		const { account } = yield* findZone();
		const path = `/accounts/${account.id}/browser-run/screenshot`;
		const image = yield* send("POST", path, {
			url,
			viewport: { width: 1280, height: 720, deviceScaleFactor: 0.8 },
			gotoOptions: { waitUntil: "networkidle2", timeout: 20_000 },
			screenshotOptions: { type: "webp", quality: 80 },
		}).pipe(
			Effect.flatMap(({ arrayBuffer }) => arrayBuffer),
			Effect.scoped,
			Effect.timeout("1 minute"),
		);
		return Buffer.from(image);
	});

	return {
		openTunnel,
		pointToTunnel,
		removeAddress,
		closeTunnel,
		takeScreenshot,
	};
});

export class Cloudflare extends Context.Service<
	Cloudflare,
	Effect.Success<typeof make>
>()("server/Cloudflare") {
	static readonly layer = Layer.effect(Cloudflare, make);
}

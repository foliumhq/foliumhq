import { S3Client } from "bun";
import { Context, Effect, Layer, Option, Redacted } from "effect";
import { ServerConfig } from "../config";
import { CACHE_PARTS } from "./build-script";

const files = [...Array(CACHE_PARTS).keys(), "build"];

const getKeys = (serviceId: string) =>
	files.map((file) => `${serviceId}/${file}`);

const make = Effect.gen(function* () {
	const { buildCache } = yield* ServerConfig;
	const bucket = Option.map(
		buildCache,
		({ endpoint, bucket, region, accessKeyId, secretAccessKey }) =>
			new S3Client({
				endpoint: endpoint.href,
				bucket,
				region,
				accessKeyId,
				secretAccessKey: Redacted.value(secretAccessKey),
			}),
	);

	const getLinks = (serviceId: string) =>
		Option.map(bucket, (client) => {
			const presign = (method: "GET" | "PUT") =>
				getKeys(serviceId)
					.map((key) => client.presign(key, { method, expiresIn: 60 * 60 }))
					.join("\n");
			return { downloads: presign("GET"), uploads: presign("PUT") };
		});

	const remove = Effect.fn("BuildCache.remove")(function* (serviceId: string) {
		if (Option.isNone(bucket)) return;
		yield* Effect.forEach(getKeys(serviceId), (key) =>
			Effect.tryPromise(() => bucket.value.delete(key)),
		);
	});

	return { isEnabled: Option.isSome(bucket), getLinks, remove };
});

export class BuildCache extends Context.Service<
	BuildCache,
	Effect.Success<typeof make>
>()("server/builds/BuildCache") {
	static readonly layer = Layer.effect(BuildCache, make);
}

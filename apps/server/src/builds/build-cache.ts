import { CryptoHasher, S3Client } from "bun";
import {
	Context,
	Duration,
	Effect,
	Layer,
	Option,
	Redacted,
	Schema,
} from "effect";
import { ServerConfig } from "../config";
import { CACHE_PARTS } from "./build-script";

const SavedCache = Schema.fromJsonString(
	Schema.Struct({
		key: Schema.String,
		sha: Schema.String,
		folder: Schema.String,
	}),
);

type CachedBuild = {
	readonly serviceId: string;
	readonly branch: string;
	readonly sha: string;
	readonly variables: Readonly<Record<string, string>>;
};

const make = Effect.gen(function* () {
	const { buildCache, authSecret } = yield* ServerConfig;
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

	const getKey = ({ branch, variables }: CachedBuild) =>
		new CryptoHasher("sha256", Redacted.value(authSecret))
			.update(JSON.stringify(["build-cache", branch, variables]))
			.digest("hex");

	const sign = (
		client: S3Client,
		folder: string,
		method: "GET" | "PUT",
		lifetime: Duration.Duration,
	) =>
		[...Array(CACHE_PARTS).keys()]
			.map((part) =>
				client.presign(`${folder}/${part}`, {
					method,
					expiresIn: Duration.toSeconds(lifetime),
				}),
			)
			.join("\n");

	const removeFiles = Effect.fnUntraced(function* (
		client: S3Client,
		serviceId: string,
		isKept: (key: string) => boolean,
	) {
		const { contents = [] } = yield* Effect.tryPromise(() =>
			client.list({ prefix: `${serviceId}/` }),
		);
		yield* Effect.forEach(
			contents.filter(({ key }) => !isKept(key)),
			({ key }) => Effect.tryPromise(() => client.delete(key)),
			{ discard: true },
		);
	});

	const remove = Effect.fn("BuildCache.remove")(function* (serviceId: string) {
		if (Option.isNone(bucket)) return;
		yield* removeFiles(bucket.value, serviceId, () => false);
	});

	const findDownloads = Effect.fn("BuildCache.findDownloads")(function* (
		build: CachedBuild,
	) {
		if (Option.isNone(bucket)) return "";
		const { serviceId, sha } = build;
		const saved = yield* Effect.tryPromise(() =>
			bucket.value.file(`${serviceId}/build`).text(),
		).pipe(
			Effect.flatMap(Schema.decodeUnknownEffect(SavedCache)),
			Effect.timeout("10 seconds"),
			Effect.option,
		);
		if (Option.isNone(saved)) return "";
		if (saved.value.key !== getKey(build)) {
			yield* remove(serviceId).pipe(
				Effect.timeout("10 seconds"),
				Effect.ignore,
			);
			return "";
		}
		if (saved.value.sha === sha) return "";
		return sign(
			bucket.value,
			`${serviceId}/${saved.value.folder}`,
			"GET",
			Duration.minutes(5),
		);
	});

	const getUploads = (serviceId: string, folder: string) =>
		Option.match(bucket, {
			onNone: () => "",
			onSome: (client) =>
				sign(client, `${serviceId}/${folder}`, "PUT", Duration.minutes(10)),
		});

	const publish = Effect.fn("BuildCache.publish")(function* (
		build: CachedBuild,
		folder: string,
	) {
		if (Option.isNone(bucket)) return;
		const { serviceId, sha } = build;
		const saved = yield* Schema.encodeEffect(SavedCache)({
			key: getKey(build),
			sha,
			folder,
		});
		yield* Effect.tryPromise(() =>
			bucket.value.write(`${serviceId}/build`, saved),
		);
		yield* removeFiles(
			bucket.value,
			serviceId,
			(key) =>
				key === `${serviceId}/build` ||
				key.startsWith(`${serviceId}/${folder}/`),
		);
	});

	return {
		isEnabled: Option.isSome(bucket),
		findDownloads,
		getUploads,
		publish,
		remove,
	};
});

export class BuildCache extends Context.Service<
	BuildCache,
	Effect.Success<typeof make>
>()("server/builds/BuildCache") {
	static readonly layer = Layer.effect(BuildCache, make);
}

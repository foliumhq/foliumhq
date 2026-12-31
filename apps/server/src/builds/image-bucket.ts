import { AwsClient } from "aws4fetch";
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
import { getBucket } from "./get-bucket";
import { IMAGE_PARTS } from "./upload-image-script";

const FOLDER = "images/";

const getKey = (deploymentId: string) => `${FOLDER}${deploymentId}.tar`;

const make = Effect.gen(function* () {
	const { buildCache } = yield* ServerConfig;
	const bucket = yield* getBucket;

	const startUpload = Effect.fn("ImageBucket.startUpload")(function* (
		deploymentId: string,
	) {
		if (Option.isNone(buildCache)) return Option.none();
		const { endpoint, region, accessKeyId, secretAccessKey } = buildCache.value;
		const client = new AwsClient({
			service: "s3",
			region,
			accessKeyId,
			secretAccessKey: Redacted.value(secretAccessKey),
			retries: 3,
		});
		const { href } = new URL(
			`${buildCache.value.bucket}/${getKey(deploymentId)}`,
			endpoint,
		);
		const response = yield* Effect.tryPromise(() =>
			client.fetch(`${href}?uploads=`, { method: "POST" }),
		);
		const started = yield* Effect.tryPromise(() => response.text());
		const uploadId = yield* Schema.decodeUnknownEffect(Schema.String)(
			/<UploadId>(.+)<\/UploadId>/.exec(started)?.[1],
		);
		const sign = (method: "PUT" | "POST", query: Record<string, string>) =>
			Effect.tryPromise(() => {
				const search = new URLSearchParams({
					...query,
					uploadId,
					"X-Amz-Expires": `${Duration.toSeconds("10 minutes")}`,
				});
				return client.sign(`${href}?${search.toString()}`, {
					method,
					aws: { signQuery: true },
				});
			}).pipe(Effect.map(({ url }) => url));
		const parts = yield* Effect.forEach(
			[...Array(IMAGE_PARTS).keys()],
			(part) => sign("PUT", { partNumber: `${part + 1}` }),
		);
		return Option.some({
			PART_LINKS: parts.join("\n"),
			FINISH_LINK: yield* sign("POST", {}),
		});
	});

	const findLink = Effect.fn("ImageBucket.findLink")(function* (
		deploymentId: string,
	) {
		if (Option.isNone(bucket)) return Option.none();
		const client = bucket.value;
		const key = getKey(deploymentId);
		const isUploaded = yield* Effect.tryPromise(() => client.exists(key));
		if (!isUploaded) return Option.none();
		return Option.some(
			client.presign(key, { expiresIn: Duration.toSeconds("1 hour") }),
		);
	});

	const findIds = Effect.fn("ImageBucket.findIds")(function* () {
		if (Option.isNone(bucket)) return [];
		const { contents = [] } = yield* Effect.tryPromise(() =>
			bucket.value.list({ prefix: FOLDER }),
		);
		return contents.map(({ key }) =>
			key.slice(FOLDER.length).replace(/\.tar$/, ""),
		);
	});

	const remove = Effect.fn("ImageBucket.remove")(function* (
		deploymentId: string,
	) {
		if (Option.isNone(bucket)) return;
		yield* Effect.tryPromise(() => bucket.value.delete(getKey(deploymentId)));
	});

	return { startUpload, findLink, findIds, remove };
});

export class ImageBucket extends Context.Service<
	ImageBucket,
	Effect.Success<typeof make>
>()("server/builds/ImageBucket") {
	static readonly layer = Layer.effect(ImageBucket, make);
}

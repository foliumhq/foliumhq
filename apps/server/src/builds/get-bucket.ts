import { S3Client } from "bun";
import { Effect, Option, Redacted } from "effect";
import { ServerConfig } from "../config";

export const getBucket = Effect.map(ServerConfig, ({ buildCache }) =>
	Option.map(
		buildCache,
		({ endpoint, bucket, region, accessKeyId, secretAccessKey }) =>
			new S3Client({
				endpoint: endpoint.href,
				bucket,
				region,
				accessKeyId,
				secretAccessKey: Redacted.value(secretAccessKey),
			}),
	),
);

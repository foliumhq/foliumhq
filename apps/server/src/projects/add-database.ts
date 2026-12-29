import type { DatabaseEngine } from "@foliumhq/api/project";
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { addService } from "./add-service";

const databases = {
	postgres: {
		version: "18",
		port: 5432,
		volumePath: "/var/lib/postgresql",
		passwordVariable: "POSTGRES_PASSWORD",
	},
	redis: {
		version: "8",
		port: 6379,
		volumePath: "/data",
		passwordVariable: "REDIS_PASSWORD",
	},
};

export const addDatabase = Effect.fn("addDatabase")(function* (
	projectId: string,
	engine: DatabaseEngine,
) {
	const { version, port, volumePath, passwordVariable } = databases[engine];
	const password = SecureRandom.randomHexUnsafe(24);
	return yield* addService({
		projectId,
		name: engine,
		kind: "database",
		source: { _tag: "Database", engine, version },
		port,
		volumePath,
		environment: { [passwordVariable]: password },
	});
});

import { PgClient } from "@effect/sql-pg";
import { Live } from "@foliumhq/live/live";
import * as Drizzle from "drizzle-orm/effect-postgres";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Effect, Layer } from "effect";
import { ServerConfig } from "../config";

const Postgres = Layer.unwrap(
	Effect.map(ServerConfig, ({ databaseUrl }) =>
		PgClient.layer({ url: databaseUrl, keepAlive: "30 seconds" }),
	),
);

const Migrations = Layer.effectDiscard(
	Effect.gen(function* () {
		const db = yield* Drizzle.makeWithDefaults();
		yield* migrate(db, { migrationsFolder: "drizzle" });
	}),
);

export const Database = Live.layer.pipe(
	Layer.provide(Migrations),
	Layer.provideMerge(Postgres),
);

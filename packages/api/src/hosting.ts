import { Schema } from "effect";

export const DatabaseHost = Schema.Literals(["planetscale"]);
export type DatabaseHost = typeof DatabaseHost.Type;

export const databaseHostNames: Record<DatabaseHost, string> = {
	planetscale: "PlanetScale",
};

export const Hosting = Schema.Struct({
	host: DatabaseHost,
	status: Schema.Literals([
		"creating",
		"copying",
		"cancelling",
		"switching",
		"leaving",
		"live",
		"failed",
	]),
	database: Schema.String,
	url: Schema.NullOr(Schema.String),
	oldServerId: Schema.NullOr(Schema.String),
	oldCopyUntil: Schema.NullOr(Schema.DateTimeUtcFromMillis),
	error: Schema.NullOr(Schema.String),
});
export type Hosting = typeof Hosting.Type;

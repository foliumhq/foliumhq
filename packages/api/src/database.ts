import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { NotFound } from "./not-found";
import { AllowedIp } from "./public-port";
import { Unavailable } from "./unavailable";

export const QueryResult = Schema.Union([
	Schema.TaggedStruct("Table", {
		columns: Schema.Array(Schema.String),
		rows: Schema.Array(Schema.Array(Schema.NullOr(Schema.String))),
		rowCount: Schema.Int,
	}),
	Schema.TaggedStruct("Text", { text: Schema.String }),
]);
export type QueryResult = typeof QueryResult.Type;

export class QueryFailed extends Schema.TaggedError<
	QueryFailed,
	{ readonly brand: unique symbol }
>()("QueryFailed", { message: Schema.String }) {}

export const DatabaseTable = Schema.Struct({
	name: Schema.String,
	reference: Schema.String,
	columns: Schema.Array(Schema.String),
});
export type DatabaseTable = typeof DatabaseTable.Type;

export const NewUserAccess = Schema.Literals(["read", "write"]);
export type NewUserAccess = typeof NewUserAccess.Type;

export const DatabaseUser = Schema.Struct({
	name: Schema.String,
	access: Schema.Literals(["admin", ...NewUserAccess.literals, "custom"]),
});
export type DatabaseUser = typeof DatabaseUser.Type;

export const DatabaseUserName = Schema.String.check(
	Schema.isPattern(/^[a-z_][a-z0-9_]{0,62}$/),
);

export const Extension = Schema.Struct({
	name: Schema.String,
	description: Schema.String,
	isInstalled: Schema.Boolean,
});
export type Extension = typeof Extension.Type;

const service = { serviceId: Schema.String };
const error = Schema.Union([NotFound, Unavailable, QueryFailed]);

export class DatabasesRpc extends RpcGroup.make(
	Rpc.make("RunQuery", {
		payload: { ...service, text: Schema.String },
		success: Schema.Array(QueryResult),
		error,
	}),
	Rpc.make("Tables", {
		payload: service,
		success: Schema.Array(DatabaseTable),
		error,
	}),
	Rpc.make("DatabaseUsers", {
		payload: service,
		success: Schema.Array(DatabaseUser),
		error,
	}),
	Rpc.make("AddDatabaseUser", {
		payload: { ...service, name: DatabaseUserName, access: NewUserAccess },
		success: Schema.Struct({ url: Schema.String }),
		error,
	}),
	Rpc.make("RemoveDatabaseUser", {
		payload: { ...service, name: Schema.String },
		error,
	}),
	Rpc.make("Extensions", {
		payload: service,
		success: Schema.Array(Extension),
		error,
	}),
	Rpc.make("SetExtension", {
		payload: {
			...service,
			name: Schema.String,
			isInstalled: Schema.Boolean,
		},
		error,
	}),
	Rpc.make("OpenDatabase", { payload: service, error }),
	Rpc.make("CloseDatabase", { payload: service, error }),
	Rpc.make("RenewPublicLogin", { payload: service, error }),
	Rpc.make("PublicPassword", {
		payload: service,
		success: Schema.NullOr(Schema.String),
		error,
	}),
	Rpc.make("ChangeAllowedIps", {
		payload: {
			...service,
			added: Schema.Array(AllowedIp),
			removed: Schema.Array(Schema.String),
		},
		error,
	}),
).middleware(Auth) {}

import * as LiveRpc from "@foliumhq/live/live-rpc";
import { Effect, Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { NotFound } from "./not-found";
import { ServiceKind } from "./project";
import { Unavailable } from "./unavailable";

export const CloudProvider = Schema.Literals(["vultr", "digitalocean", "aws"]);
export type CloudProvider = typeof CloudProvider.Type;

export const Server = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	provider: Schema.Literals(["vultr", "digitalocean", "aws", "own"]),
	location: Schema.String,
	specs: Schema.String,
	status: Schema.Literals([
		"creating",
		"connecting",
		"online",
		"offline",
		"failed",
	]),
	freePercent: Schema.Finite,
	error: Schema.NullOr(Schema.String),
});
export type Server = typeof Server.Type;

export const CONNECTION_HELP_URL =
	"https://docs.foliumhq.com/connection-problems";

export const Cloud = Schema.Literals(["aws", "google", "azure", "other"]);
export type Cloud = typeof Cloud.Type;

export const LinkProblem = Schema.Struct({
	message: Schema.String,
	serverId: Schema.String,
	cloud: Cloud,
	fix: Schema.Literals([
		"open-port",
		"allow-udp",
		"allow-udp-on-both",
		"add-public-ip",
	]),
});
export type LinkProblem = typeof LinkProblem.Type;

export const ServerLink = Schema.Struct({
	serverIds: Schema.Array(Schema.String),
	status: Schema.Literals(["connecting", "connected", "failed"]),
	problem: Schema.NullOr(LinkProblem),
});
export type ServerLink = typeof ServerLink.Type;

export const RefusedServer = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	message: Schema.String,
	cloud: Cloud,
	fix: Schema.Literals(["allow-udp", "add-public-ip"]),
});
export type RefusedServer = typeof RefusedServer.Type;

export const DeletedServer = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	purgeAt: Schema.DateTimeUtcFromMillis,
});
export type DeletedServer = typeof DeletedServer.Type;

export const ServerService = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	kind: ServiceKind,
	project: Schema.String,
	outcome: Schema.Literals(["deleted", "stops", "moves", "waits"]),
});
export type ServerService = typeof ServerService.Type;

export const ServerOffer = Schema.Struct({
	provider: CloudProvider,
	specs: Schema.String,
	location: Schema.String,
	pricePerMonth: Schema.Finite,
});
export type ServerOffer = typeof ServerOffer.Type;

export class ServersRpc extends RpcGroup.make(
	LiveRpc.query("Servers", {
		payload: { organizationId: Schema.String },
		success: Schema.Array(Server),
		error: NotFound,
	}),
	Rpc.make("CreateServer", {
		payload: { organizationId: Schema.String, provider: CloudProvider },
		success: Schema.Struct({ authorizeUrl: Schema.NullOr(Schema.String) }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("CreateInstallCommand", {
		payload: {
			organizationId: Schema.String,
			refusedId: Schema.optionalKey(Schema.String),
		},
		success: Schema.Struct({
			command: Schema.String,
			hasRoom: Schema.Boolean.pipe(
				Schema.withDecodingDefaultKey(Effect.succeed(true)),
			),
		}),
		error: NotFound,
	}),
	Rpc.make("RenameServer", {
		payload: { serverId: Schema.String, name: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	LiveRpc.query("ServerServices", {
		payload: { serverId: Schema.String },
		success: Schema.Array(ServerService),
		error: NotFound,
	}),
	LiveRpc.query("ServerLinks", {
		payload: { organizationId: Schema.String },
		success: Schema.Array(ServerLink),
		error: NotFound,
	}),
	Rpc.make("ConnectServers", {
		payload: { serverId: Schema.String, otherId: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	LiveRpc.query("RefusedServers", {
		payload: { organizationId: Schema.String },
		success: Schema.Array(RefusedServer),
		error: NotFound,
	}),
	LiveRpc.query("DeletedServers", {
		payload: { organizationId: Schema.String },
		success: Schema.Array(DeletedServer),
		error: NotFound,
	}),
	Rpc.make("DeleteServer", {
		payload: { serverId: Schema.String },
		error: NotFound,
	}),
	Rpc.make("RestoreServer", {
		payload: { serverId: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("PurgeServer", {
		payload: { serverId: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
).middleware(Auth) {}

export class ServerOffersRpc extends RpcGroup.make(
	Rpc.make("ServerOffers", {
		success: Schema.Array(ServerOffer),
	}),
).middleware(Auth) {}

import * as LiveRpc from "@foliumhq/live/live-rpc";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { NotFound } from "./not-found";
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
		payload: { organizationId: Schema.String },
		success: Schema.Struct({ command: Schema.String }),
		error: NotFound,
	}),
	Rpc.make("RenameServer", {
		payload: { serverId: Schema.String, name: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
).middleware(Auth) {}

export class ServerOffersRpc extends RpcGroup.make(
	Rpc.make("ServerOffers", {
		success: Schema.Array(ServerOffer),
	}),
).middleware(Auth) {}

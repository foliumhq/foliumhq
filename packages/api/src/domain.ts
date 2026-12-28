import { Schema } from "effect";
import { RpcGroup } from "effect/rpc";
import { authMutation } from "./auth";
import { NotFound } from "./not-found";
import { Unavailable } from "./unavailable";

export const Domain = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	isFolium: Schema.Boolean,
	status: Schema.Literals(["waiting-dns", "issuing", "live", "failed"]),
	dnsHost: Schema.NullOr(Schema.Literal("cloudflare")),
	records: Schema.Array(
		Schema.Struct({
			type: Schema.Literals(["A", "CNAME", "TXT"]),
			name: Schema.String,
			value: Schema.String,
		}),
	),
	error: Schema.NullOr(Schema.String),
});
export type Domain = typeof Domain.Type;

export class DomainTaken extends Schema.TaggedError<
	DomainTaken,
	{ readonly brand: unique symbol }
>()("DomainTaken", { domain: Schema.String }) {}

export class DomainsRpc extends RpcGroup.make(
	authMutation("AddDomain", {
		payload: { serviceId: Schema.String, name: Schema.String },
		success: Schema.Struct({ domainId: Schema.String }),
		error: Schema.Union([NotFound, DomainTaken, Unavailable]),
	}),
	authMutation("ConnectDnsHost", {
		payload: { domainId: Schema.String },
		success: Schema.Struct({ authorizeUrl: Schema.NullOr(Schema.String) }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	authMutation("RemoveDomain", {
		payload: { domainId: Schema.String },
		success: Schema.Void,
		error: Schema.Union([NotFound, Unavailable]),
	}),
) {}

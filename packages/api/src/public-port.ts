import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { NotFound } from "./not-found";
import { Unavailable } from "./unavailable";

export const PortProtocol = Schema.Literals(["tcp", "udp"]);
export type PortProtocol = typeof PortProtocol.Type;

export const Port = Schema.Int.check(
	Schema.isBetween({ minimum: 1, maximum: 65_535 }),
);

export const PublicPort = Schema.Struct({
	id: Schema.String,
	protocol: PortProtocol,
	port: Schema.Int,
	address: Schema.String,
});
export type PublicPort = typeof PublicPort.Type;

const IP =
	/^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$|\/)|(?=$|\/))){4}(?:\/(?:3[0-2]|[12]?\d))?$/;
export const AllowedIp = Schema.String.check(
	Schema.isPattern(IP, {
		message: "Use an IP like 203.0.113.7, or a range like 198.51.100.0/24",
	}),
);

export const PublicAccess = Schema.Struct({
	login: Schema.String,
	address: Schema.String,
	allowedIps: Schema.Array(Schema.String),
});
export type PublicAccess = typeof PublicAccess.Type;

export const getPublicUrl = (
	{ login, address }: PublicAccess,
	password: string,
) => `postgresql://${login}:${password}@${address}/postgres?sslmode=require`;

export class PublicPortsRpc extends RpcGroup.make(
	Rpc.make("OpenPort", {
		payload: { serviceId: Schema.String, protocol: PortProtocol, port: Port },
		success: Schema.Struct({ portId: Schema.String }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("ClosePort", {
		payload: { portId: Schema.String },
		error: NotFound,
	}),
).middleware(Auth) {}

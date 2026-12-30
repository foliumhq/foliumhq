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

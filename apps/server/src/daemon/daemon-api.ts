import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { NetworkCheck, NetworkVerdict, Registration } from "./protocol";

export class TokenExpired extends Schema.TaggedError<
	TokenExpired,
	{ readonly brand: unique symbol }
>()("TokenExpired", {}, { httpApiStatus: 401 }) {}

export class ServerLimitReached extends Schema.TaggedError<
	ServerLimitReached,
	{ readonly brand: unique symbol }
>()("ServerLimitReached", {}, { httpApiStatus: 402 }) {}

export class DaemonApi extends HttpApiGroup.make("daemon").add(
	HttpApiEndpoint.post("check", "/api/daemon/check", {
		payload: NetworkCheck,
		success: NetworkVerdict,
		error: TokenExpired,
	}),
	HttpApiEndpoint.post("register", "/api/daemon/register", {
		payload: Registration,
		error: [TokenExpired, ServerLimitReached],
	}),
) {}

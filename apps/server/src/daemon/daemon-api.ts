import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { Registration } from "./protocol";

export class TokenExpired extends Schema.TaggedError<
	TokenExpired,
	{ readonly brand: unique symbol }
>()("TokenExpired", {}, { httpApiStatus: 401 }) {}

export class DaemonApi extends HttpApiGroup.make("daemon").add(
	HttpApiEndpoint.post("register", "/api/daemon/register", {
		payload: Registration,
		error: TokenExpired,
	}),
) {}

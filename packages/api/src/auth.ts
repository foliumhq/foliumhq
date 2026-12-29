import { Context, Schema } from "effect";
import { RpcMiddleware } from "effect/rpc";

export class CurrentUser extends Context.Service<
	CurrentUser,
	{ readonly id: string; readonly isAgent: boolean }
>()("api/CurrentUser") {}

export class Unauthorized extends Schema.TaggedError<
	Unauthorized,
	{ readonly brand: unique symbol }
>()("Unauthorized", {}) {}

export class Auth extends RpcMiddleware.Service<
	Auth,
	{ provides: CurrentUser }
>()("api/Auth", { error: Unauthorized }) {}

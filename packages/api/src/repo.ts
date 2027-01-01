import { Effect, Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";

export const Repo = Schema.Struct({
	fullName: Schema.String,
	language: Schema.NullOr(Schema.String),
	pushedAt: Schema.DateTimeUtcFromMillis,
	isPrivate: Schema.Boolean,
	isOwn: Schema.Boolean.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false)),
	),
});
export type Repo = typeof Repo.Type;

export const RepoList = Schema.Struct({
	repos: Schema.Array(Repo),
	connectUrl: Schema.NullOr(Schema.String),
});

export class ReposUnavailable extends Schema.TaggedError<
	ReposUnavailable,
	{ readonly brand: unique symbol }
>()("ReposUnavailable", { message: Schema.String }) {}

export class ReposRpc extends RpcGroup.make(
	Rpc.make("Repos", {
		payload: { search: Schema.String, limit: Schema.optional(Schema.Int) },
		success: RepoList,
		error: ReposUnavailable,
	}),
).middleware(Auth) {}

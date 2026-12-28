import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth, authMutation } from "./auth";
import { NotFound } from "./not-found";
import { Unavailable } from "./unavailable";

export const Repo = Schema.Struct({
	fullName: Schema.String,
	language: Schema.NullOr(Schema.String),
	pushedAt: Schema.DateTimeUtcFromMillis,
	isPrivate: Schema.Boolean,
});
export type Repo = typeof Repo.Type;

export class ReposUnavailable extends Schema.TaggedError<
	ReposUnavailable,
	{ readonly brand: unique symbol }
>()("ReposUnavailable", { message: Schema.String }) {}

export class ReposRpc extends RpcGroup.make(
	Rpc.make("Repos", {
		payload: { search: Schema.String },
		success: Schema.Struct({
			isGitHubConnected: Schema.Boolean,
			repos: Schema.Array(Repo),
		}),
		error: ReposUnavailable,
	}).middleware(Auth),
) {}

export class GitHubRpc extends RpcGroup.make(
	authMutation("ConnectGitHub", {
		payload: { organizationId: Schema.String },
		success: Schema.Struct({ authorizeUrl: Schema.String }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
) {}

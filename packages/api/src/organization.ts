import * as LiveRpc from "@foliumhq/live/live-rpc";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { Auth } from "./auth";
import { NotFound } from "./not-found";
import { Unavailable } from "./unavailable";

export const Role = Schema.Literals(["owner", "member"]);
export type Role = typeof Role.Type;

export const OrganizationName = Schema.Trimmed.check(
	Schema.isNonEmpty(),
	Schema.isMaxLength(60),
);

export const Member = Schema.Struct({
	userId: Schema.String,
	name: Schema.String,
	email: Schema.String,
	role: Role,
});
export type Member = typeof Member.Type;

export const Invite = Schema.Struct({
	id: Schema.String,
	inviter: Schema.String,
	expiresAt: Schema.DateTimeUtcFromMillis,
});
export type Invite = typeof Invite.Type;

export const ReceivedInvite = Schema.Struct({
	organizationId: Schema.String,
	organization: Schema.String,
	inviter: Schema.String,
});
export type ReceivedInvite = typeof ReceivedInvite.Type;

export class OrganizationsRpc extends RpcGroup.make(
	Rpc.make("CreateOrganization", {
		payload: { name: OrganizationName },
		success: Schema.Struct({ organizationId: Schema.String }),
	}),
	Rpc.make("RenameOrganization", {
		payload: { organizationId: Schema.String, name: OrganizationName },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("DeleteOrganization", {
		payload: { organizationId: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	LiveRpc.query("Members", {
		payload: { organizationId: Schema.String },
		success: Schema.Array(Member),
		error: NotFound,
	}),
	Rpc.make("SetMemberRole", {
		payload: {
			organizationId: Schema.String,
			userId: Schema.String,
			role: Role,
		},
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("RemoveMember", {
		payload: { organizationId: Schema.String, userId: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	LiveRpc.query("Invites", {
		payload: { organizationId: Schema.String },
		success: Schema.Array(Invite),
		error: NotFound,
	}),
	Rpc.make("CreateInvite", {
		payload: { organizationId: Schema.String },
		success: Schema.Struct({ inviteId: Schema.String, url: Schema.String }),
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("CancelInvite", {
		payload: { organizationId: Schema.String, inviteId: Schema.String },
		error: Schema.Union([NotFound, Unavailable]),
	}),
	Rpc.make("ReceivedInvite", {
		payload: { token: Schema.String },
		success: ReceivedInvite,
		error: NotFound,
	}),
	Rpc.make("AcceptInvite", {
		payload: { token: Schema.String },
		success: Schema.Struct({ organizationId: Schema.String }),
		error: NotFound,
	}),
).middleware(Auth) {}

import { Member, Role } from "@foliumhq/api/organization";
import { Button } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, ChevronDown, Copy, Link, LogOut, Trash2 } from "lucide";
import { ConfirmDialog } from "#components/confirm-dialog";
import { CopyText } from "#components/copy-text";
import { formatDay } from "#components/format-day";
import { CancelInvite } from "../commands/cancel-invite";
import { CreateInvite } from "../commands/create-invite";
import { RemoveMember } from "../commands/remove-member";
import { SetMemberRole } from "../commands/set-member-role";
import { WatchInvites } from "../queries/watch-invites";
import { WatchMembers } from "../queries/watch-members";

const roleNames: Record<Role, string> = { owner: "Owner", member: "Member" };

const MembersDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ChangedRole: { userId: Schema.String, role: Role },
	ClickedRemove: { member: Member },
	RequestedCloseRemove: {},
	ConfirmedRemove: { member: Member },
	SucceededRemoveMember: {},
	ClickedInvite: {},
	SucceededCreateInvite: { inviteId: Schema.String, url: Schema.String },
	ClickedCopy: { url: Schema.String },
	CompletedCopy: { isCopied: Schema.Boolean },
	ClickedCancelInvite: { inviteId: Schema.String },
	FailedRequest: { reason: Schema.String },
});

const MembersDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} });

const onFailure = (error: { _tag: string; message: string }) =>
	MembersDialogMessage.FailedRequest({
		reason:
			error._tag === "Unavailable"
				? error.message
				: "Couldn’t reach Folium. Try again.",
	});

const finish = Command.match({ onSuccess: () => Component.noop, onFailure });

const MembersDialogNoDeps = Html.component({
	name: "MembersDialog",
	props: Schema.Struct({
		organization: Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			role: Role,
		}),
		userId: Schema.String,
	}),
	model: Schema.Struct({
		removing: Schema.NullOr(Member),
		invite: Schema.NullOr(
			Schema.Struct({ inviteId: Schema.String, url: Schema.String }),
		),
		isCopied: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: MembersDialogMessage,
	events: MembersDialogEvents,
	queries: {
		members: {
			query: WatchMembers,
			args: ({ props }) => ({ organizationId: props.organization.id }),
		},
		invites: {
			query: WatchInvites,
			args: ({ props }) => ({ organizationId: props.organization.id }),
		},
	},
}).make({
	init: () => ({ removing: null, invite: null, isCopied: false, error: null }),
	update: {
		RequestedCloseDialog: ($) => $.emit(MembersDialogEvents.RequestedClose()),
		ChangedRole: ($, { userId, role }) =>
			$.evolve({ error: null }).run(
				SetMemberRole.make({
					organizationId: $.props.organization.id,
					userId,
					role,
				}).pipe(finish),
			),
		ClickedRemove: ($, { member }) =>
			$.evolve({ removing: member, error: null }),
		RequestedCloseRemove: ($) => $.evolve({ removing: null, error: null }),
		ConfirmedRemove: ($, { member }) =>
			$.evolve({ error: null }).run(
				RemoveMember.make({
					organizationId: $.props.organization.id,
					userId: member.userId,
				}).pipe(
					Command.match({
						onSuccess: () => MembersDialogMessage.SucceededRemoveMember(),
						onFailure,
					}),
				),
			),
		SucceededRemoveMember: ($) => $.evolve({ removing: null }),
		ClickedInvite: ($) =>
			$.evolve({ error: null, isCopied: false }).run(
				CreateInvite.make({
					organizationId: $.props.organization.id,
				}).pipe(
					Command.match({
						onSuccess: (invite) =>
							MembersDialogMessage.SucceededCreateInvite(invite),
						onFailure,
					}),
				),
			),
		SucceededCreateInvite: ($, { inviteId, url }) =>
			$.evolve({ invite: { inviteId, url } }),
		ClickedCopy: ($, { url }) =>
			$.run(
				CopyText.make({ text: url }).pipe(
					Command.map((isCopied) =>
						MembersDialogMessage.CompletedCopy({ isCopied }),
					),
				),
			),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
		ClickedCancelInvite: ($, { inviteId }) =>
			$.evolve({ error: null }).run(
				CancelInvite.make({
					organizationId: $.props.organization.id,
					inviteId,
				}).pipe(finish),
			),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { removing, invite, isCopied, error }) => {
		const { organization, userId } = h.props;
		if (removing !== null) {
			const isLeaving = removing.userId === userId;
			return ConfirmDialog(h, {
				key: "remove",
				title: isLeaving
					? `Leave ${organization.name}?`
					: `Remove ${removing.name}?`,
				action: isLeaving ? "Leave" : "Remove",
				error,
				isRunning: h.isRunning(RemoveMember),
				onConfirm: MembersDialogMessage.ConfirmedRemove({ member: removing }),
				onRequestClose: MembersDialogMessage.RequestedCloseRemove(),
				children: [
					h.p
						.class("dialog-text")
						.children(
							isLeaving
								? "You lose access to its projects and servers. An owner has to invite you again."
								: `They lose access to ${organization.name}’s projects and servers.`,
						),
				],
			});
		}

		const isOwner = organization.role === "owner";
		const members = AsyncResult.isSuccess(h.queries.members)
			? h.queries.members.value
			: [];
		const invites =
			isOwner && AsyncResult.isSuccess(h.queries.invites)
				? h.queries.invites.value
				: [];
		const isLinkUsable = invites.some(({ id }) => id === invite?.inviteId);

		return Dialog(h, {
			key: "members",
			title: "Members",
			isOpen: true,
			onRequestClose: MembersDialogMessage.RequestedCloseDialog(),
			children: [
				h.ul.class("dialog-list").children(
					members.map((member) => {
						const isSelf = member.userId === userId;
						const canRemove = (isOwner || isSelf) && members.length > 1;

						return h.li
							.key(member.userId)
							.class("dialog-row")
							.children(
								h.span(member.name),
								h.small(member.email),
								h.span.class("row-end").children(
									isOwner && members.length > 1
										? h.label.class("dialog-select").children(
												h.select
													.attr("aria-label", `Role of ${member.name}`)
													.value(member.role)
													.on("change", ({ value }) =>
														MembersDialogMessage.ChangedRole({
															userId: member.userId,
															role: value === "owner" ? "owner" : "member",
														}),
													)
													.children(
														Role.literals.map((role) =>
															h.option
																.key(role)
																.attr("value", role)
																.children(roleNames[role]),
														),
													),
												Icon(h, { icon: ChevronDown }),
											)
										: roleNames[member.role],
									canRemove &&
										Button(h, {
											variant: "ghost",
											size: "icon",
											onPress: MembersDialogMessage.ClickedRemove({ member }),
										})
											.attr(
												"aria-label",
												isSelf
													? `Leave ${organization.name}`
													: `Remove ${member.name}`,
											)
											.children(Icon(h, { icon: isSelf ? LogOut : Trash2 })),
								),
							);
					}),
				),
				invites.length > 0 && h.h3.key("invites").children("Invites"),
				invites.length > 0 &&
					h.ul
						.key("invite-list")
						.class("dialog-list")
						.children(
							invites.map(({ id, inviter, expiresAt }) =>
								h.li
									.key(id)
									.class("dialog-row")
									.children(
										Icon(h, { icon: Link }),
										h.span(`From ${inviter}`),
										h.small(`Until ${formatDay(expiresAt)}`),
										h.span.class("row-end").children(
											Button(h, {
												variant: "ghost",
												size: "icon",
												onPress: MembersDialogMessage.ClickedCancelInvite({
													inviteId: id,
												}),
											})
												.attr("aria-label", "Cancel invite")
												.children(Icon(h, { icon: Trash2 })),
										),
									),
							),
						),
				invite !== null &&
					isLinkUsable &&
					h.h3.key("link").children("Send this link. It works for one person"),
				invite !== null &&
					isLinkUsable &&
					h.div
						.key("link-box")
						.class("dialog-command")
						.children(
							h.code(invite.url),
							Button(h, {
								variant: "ghost",
								size: "icon",
								onPress: MembersDialogMessage.ClickedCopy({ url: invite.url }),
							})
								.attr("aria-label", isCopied ? "Copied" : "Copy the link")
								.children(Icon(h, { icon: isCopied ? Check : Copy })),
						),
				error !== null &&
					h.p
						.key("error")
						.class("form-error")
						.attr("role", "alert")
						.children(error),
				isOwner &&
					h.div
						.key("actions")
						.class("dialog-actions")
						.children(
							Button(h, {
								size: "sm",
								disabled: h.isRunning(CreateInvite),
								onPress: MembersDialogMessage.ClickedInvite(),
							}).children("Invite someone"),
						),
			],
		});
	},
});

export const MembersDialog = MembersDialogNoDeps.pipe(
	Component.provide([
		WatchMembers.layer,
		WatchInvites.layer,
		SetMemberRole.layer,
		RemoveMember.layer,
		CreateInvite.layer,
		CancelInvite.layer,
	]),
);

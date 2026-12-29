import type { Server } from "@foliumhq/api/server";
import { CloudProvider } from "@foliumhq/api/server";
import { Button } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import { Icon } from "@foliumhq/ui/components/icon";
import {
	StatusDot,
	type StatusDotProps,
} from "@foliumhq/ui/components/status-dot";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import {
	Check,
	ChevronRight,
	Copy,
	Pencil,
	Server as ServerIcon,
	Trash2,
} from "lucide";
import { CopyText } from "#components/copy-text";
import { formatDay } from "#components/format-day";
import { OpenUrl } from "#components/open-url";
import { CreateInstallCommand } from "../commands/create-install-command";
import { CreateServer } from "../commands/create-server";
import { RestoreServer } from "../commands/restore-server";
import { ListServerOffers } from "../queries/list-server-offers";
import { WatchDeletedServers } from "../queries/watch-deleted-servers";
import { WatchServers } from "../queries/watch-servers";
import { DeleteServerDialog, ServerDeletion } from "./delete-server-dialog";

const providerNames: Record<Server["provider"], string> = {
	vultr: "Vultr",
	digitalocean: "DigitalOcean",
	aws: "AWS",
	own: "Your machine",
};

const serverStatuses: Record<Server["status"], string> = {
	creating: "Creating",
	connecting: "Connecting",
	online: "Online",
	offline: "Offline",
	failed: "Failed",
};

const serverDots: Record<Server["status"], StatusDotProps["status"]> = {
	creating: "pending",
	connecting: "pending",
	online: "online",
	offline: "failed",
	failed: "failed",
};

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const ServerNameRef = Html.ref("ServerName", "input");

const leaveServerName = (serverId: string) =>
	HtmlCommand.Blur.make({ ref: ServerNameRef.at(serverId) }).pipe(
		Command.asNoop,
	);

const AddServerDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedOffer: { provider: CloudProvider },
	SucceededCreateServer: { authorizeUrl: Schema.NullOr(Schema.String) },
	SucceededCreateInstallCommand: { command: Schema.String },
	ClickedCopy: {},
	CompletedCopy: { isCopied: Schema.Boolean },
	ClickedDelete: { deletion: ServerDeletion },
	RequestedCloseDelete: {},
	ClickedRestore: { serverId: Schema.String },
	UpdatedServerName: { serverId: Schema.String, name: Schema.String },
	SubmittedServerName: { serverId: Schema.String },
	PressedEscapeInServerName: { serverId: Schema.String },
	FailedRequest: { reason: Schema.String },
});

const AddServerDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	StartedRename: {},
	RequestedRename: { serverId: Schema.String, name: Schema.String },
});

const AddServerDialogNoDeps = Html.component({
	name: "AddServerDialog",
	props: Schema.Struct({
		organizationId: Schema.String,
		renameError: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		command: Schema.NullOr(Schema.String),
		isCopied: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
		deletion: Schema.NullOr(ServerDeletion),
		renaming: Schema.NullOr(
			Schema.Struct({ serverId: Schema.String, name: Schema.String }),
		),
	}),
	message: AddServerDialogMessage,
	events: AddServerDialogEvents,
	queries: {
		offers: { query: ListServerOffers, args: () => ({}) },
		servers: {
			query: WatchServers,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
		deleted: {
			query: WatchDeletedServers,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
	},
}).make({
	init: ($) =>
		$.set({
			command: null,
			isCopied: false,
			error: null,
			deletion: null,
			renaming: null,
		}).run(
			CreateInstallCommand.make({
				organizationId: $.props.organizationId,
			}).pipe(
				Command.match({
					onSuccess: ({ command }) =>
						AddServerDialogMessage.SucceededCreateInstallCommand({ command }),
					onFailure: () =>
						AddServerDialogMessage.FailedRequest({ reason: UNREACHABLE }),
				}),
			),
		),
	update: {
		RequestedCloseDialog: ($) => $.emit(AddServerDialogEvents.RequestedClose()),
		ClickedOffer: ($, { provider }) =>
			$.evolve({ error: null }).run(
				CreateServer.make({
					organizationId: $.props.organizationId,
					provider,
				}).pipe(
					Command.match({
						onSuccess: ({ authorizeUrl }) =>
							AddServerDialogMessage.SucceededCreateServer({ authorizeUrl }),
						onFailure: (error) =>
							AddServerDialogMessage.FailedRequest({
								reason:
									error._tag === "Unavailable" ? error.message : UNREACHABLE,
							}),
					}),
				),
			),
		SucceededCreateServer: ($, { authorizeUrl }) =>
			authorizeUrl === null
				? $.model
				: $.run(
						OpenUrl.make({ url: authorizeUrl, target: "_blank" }).pipe(
							Command.asNoop,
						),
					),
		SucceededCreateInstallCommand: ($, { command }) => $.evolve({ command }),
		ClickedCopy: ($) =>
			$.model.command === null
				? $.model
				: $.run(
						CopyText.make({ text: $.model.command }).pipe(
							Command.map((isCopied) =>
								AddServerDialogMessage.CompletedCopy({ isCopied }),
							),
						),
					),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
		ClickedDelete: ($, { deletion }) => $.evolve({ deletion }),
		RequestedCloseDelete: ($) => $.evolve({ deletion: null }),
		ClickedRestore: ($, { serverId }) =>
			$.evolve({ error: null }).run(
				RestoreServer.make({ serverId }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							AddServerDialogMessage.FailedRequest({
								reason:
									error._tag === "Unavailable" ? error.message : UNREACHABLE,
							}),
					}),
				),
			),
		UpdatedServerName: ($, renaming) =>
			$.evolve({ renaming, error: null }).emit(
				AddServerDialogEvents.StartedRename(),
			),
		SubmittedServerName: ($, { serverId }) => {
			const { renaming } = $.model;
			const left = $.evolve({ renaming: null }).run(leaveServerName(serverId));
			return renaming === null || renaming.name.trim() === ""
				? left
				: left.emit(
						AddServerDialogEvents.RequestedRename({
							serverId: renaming.serverId,
							name: renaming.name.trim(),
						}),
					);
		},
		PressedEscapeInServerName: ($, { serverId }) =>
			$.evolve({ renaming: null }).run(leaveServerName(serverId)),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { command, isCopied, error, deletion, renaming }) => {
		if (deletion !== null) {
			return DeleteServerDialog(h, {
				key: `delete-${deletion.id}`,
				props: deletion,
				onEmit: {
					RequestedClose: () => AddServerDialogMessage.RequestedCloseDelete(),
				},
			});
		}
		const servers = AsyncResult.isSuccess(h.queries.servers)
			? h.queries.servers.value
			: [];
		const offers = AsyncResult.isSuccess(h.queries.offers)
			? h.queries.offers.value
			: [];
		const deleted = AsyncResult.isSuccess(h.queries.deleted)
			? h.queries.deleted.value
			: [];
		const isCreating = h.isRunning(CreateServer);

		return Dialog(h, {
			key: "add-server",
			title: servers.length === 0 ? "Add a server" : "Servers",
			isOpen: true,
			onRequestClose: AddServerDialogMessage.RequestedCloseDialog(),
			children: [
				servers.length > 0 &&
					h.ul.class("dialog-list").children(
						servers.map((server) =>
							h.li
								.key(server.id)
								.class("dialog-row")
								.children(
									Icon(h, { icon: ServerIcon }),
									h.form
										.class("dialog-rename")
										.on(
											"submit",
											AddServerDialogMessage.SubmittedServerName({
												serverId: server.id,
											}),
										)
										.children(
											h.label(
												h.input
													.ref(ServerNameRef.at(server.id))
													.attrs({
														"aria-label": `Rename ${server.name}`,
														autocomplete: "off",
														spellcheck: "false",
														maxlength: "63",
													})
													.value(
														renaming?.serverId === server.id
															? renaming.name
															: server.name,
													)
													.on("input", ({ value }) =>
														AddServerDialogMessage.UpdatedServerName({
															serverId: server.id,
															name: value,
														}),
													)
													.on(
														"blur",
														AddServerDialogMessage.SubmittedServerName({
															serverId: server.id,
														}),
													)
													.on(
														"keydown",
														({ key, composing }) =>
															key === "Escape" && !composing
																? AddServerDialogMessage.PressedEscapeInServerName(
																		{ serverId: server.id },
																	)
																: undefined,
														{ preventDefault: true },
													),
												Icon(h, { icon: Pencil }),
											),
										),
									h.small(
										[providerNames[server.provider], server.location]
											.filter((part) => part !== "")
											.join(" · "),
									),
									h.span.class("row-end").children(
										StatusDot(h, { status: serverDots[server.status] }),
										server.error ?? serverStatuses[server.status],
										Button(h, {
											variant: "ghost",
											size: "icon",
											onPress: AddServerDialogMessage.ClickedDelete({
												deletion: {
													id: server.id,
													name: server.name,
													isForGood: false,
												},
											}),
										})
											.attr("aria-label", `Delete ${server.name}`)
											.children(Icon(h, { icon: Trash2 })),
									),
								),
						),
					),
				deleted.length > 0 && h.h3.key("deleted").children("Deleted"),
				deleted.length > 0 &&
					h.ul
						.key("deleted-list")
						.class("dialog-list")
						.children(
							deleted.map(({ id, name, purgeAt }) =>
								h.li
									.key(id)
									.class("dialog-row")
									.children(
										Icon(h, { icon: ServerIcon }),
										name,
										h.small(`Until ${formatDay(purgeAt)}`),
										h.span.class("row-end").children(
											Button(h, {
												variant: "outline",
												size: "sm",
												disabled: h.isRunning(RestoreServer),
												onPress: AddServerDialogMessage.ClickedRestore({
													serverId: id,
												}),
											})
												.attr("aria-label", `Restore ${name}`)
												.children("Restore"),
											Button(h, {
												variant: "ghost",
												size: "icon",
												onPress: AddServerDialogMessage.ClickedDelete({
													deletion: { id, name, isForGood: true },
												}),
											})
												.attr("aria-label", `Delete ${name} for good`)
												.children(Icon(h, { icon: Trash2 })),
										),
									),
							),
						),
				offers.length > 0 && h.h3.key("create").children("Create one"),
				h.div
					.class("dialog-list")
					.attr("aria-busy", `${isCreating}`)
					.children(
						offers.map(({ provider, specs, location, pricePerMonth }) =>
							h.button
								.key(provider)
								.class("dialog-row")
								.attr("type", "button")
								.disabled(isCreating)
								.on("click", AddServerDialogMessage.ClickedOffer({ provider }))
								.children(
									providerNames[provider],
									h.small(`${specs} · ${location}`),
									h.span
										.class("row-end")
										.children(
											`$${pricePerMonth}/mo`,
											Icon(h, { icon: ChevronRight }),
										),
								),
						),
					),
				h.h3
					.key("install")
					.children(
						offers.length > 0
							? "Or run this on any Linux machine"
							: "Run this on any Linux machine",
					),
				h.div.class("dialog-command").children(
					h.code(command),
					Button(h, {
						variant: "ghost",
						size: "icon",
						disabled: command === null,
						onPress: AddServerDialogMessage.ClickedCopy(),
					})
						.attr("aria-label", isCopied ? "Copied" : "Copy the command")
						.children(Icon(h, { icon: isCopied ? Check : Copy })),
				),
				h.p
					.class("dialog-status")
					.attr("role", "status")
					.children(
						error ??
							h.props.renameError ?? [
								StatusDot(h, { status: "pending" }),
								"Waiting for a server to connect",
							],
					),
			],
		});
	},
});

export const AddServerDialog = AddServerDialogNoDeps.pipe(
	Component.provide([
		ListServerOffers.layer,
		WatchServers.layer,
		WatchDeletedServers.layer,
		RestoreServer.layer,
		CreateServer.layer,
		CreateInstallCommand.layer,
	]),
);

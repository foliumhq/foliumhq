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
} from "lucide";
import { CopyText } from "#components/copy-text";
import { OpenUrl } from "#components/open-url";
import { CreateInstallCommand } from "../commands/create-install-command";
import { CreateServer } from "../commands/create-server";
import { RenameServer } from "../commands/rename-server";
import { ListServerOffers } from "../queries/list-server-offers";
import { WatchServers } from "../queries/watch-servers";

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
	UpdatedServerName: { serverId: Schema.String, name: Schema.String },
	SubmittedServerName: { serverId: Schema.String },
	PressedEscapeInServerName: { serverId: Schema.String },
	FailedRequest: { reason: Schema.String },
});

const AddServerDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const AddServerDialogNoDeps = Html.component({
	name: "AddServerDialog",
	props: Schema.Struct({ organizationId: Schema.String }),
	model: Schema.Struct({
		command: Schema.NullOr(Schema.String),
		isCopied: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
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
	},
}).make({
	init: ($) =>
		$.set({
			command: null,
			isCopied: false,
			error: null,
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
		UpdatedServerName: ($, renaming) => $.evolve({ renaming, error: null }),
		SubmittedServerName: ($, { serverId }) => {
			const { renaming } = $.model;
			const left = $.evolve({ renaming: null }).run(leaveServerName(serverId));
			return renaming === null || renaming.name.trim() === ""
				? left
				: left.run(
						RenameServer.make({
							organizationId: $.props.organizationId,
							serverId: renaming.serverId,
							name: renaming.name.trim(),
						}).pipe(
							Command.match({
								onSuccess: () => Component.noop,
								onFailure: (error) =>
									AddServerDialogMessage.FailedRequest({
										reason:
											error._tag === "Unavailable"
												? error.message
												: UNREACHABLE,
									}),
							}),
						),
					);
		},
		PressedEscapeInServerName: ($, { serverId }) =>
			$.evolve({ renaming: null }).run(leaveServerName(serverId)),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { command, isCopied, error, renaming }) => {
		const servers = AsyncResult.isSuccess(h.queries.servers)
			? h.queries.servers.value
			: [];
		const offers = AsyncResult.isSuccess(h.queries.offers)
			? h.queries.offers.value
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
									h.span
										.class("dialog-row-end")
										.children(
											StatusDot(h, { status: serverDots[server.status] }),
											server.error ?? serverStatuses[server.status],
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
										.class("dialog-row-end")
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
						error ?? [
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
		CreateServer.layer,
		RenameServer.layer,
		CreateInstallCommand.layer,
	]),
);

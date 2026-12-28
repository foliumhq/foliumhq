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
import { Html } from "effect/ui/html";
import { Check, ChevronRight, Copy, Server as ServerIcon } from "lucide";
import { CopyText } from "#components/copy-text";
import { OpenUrl } from "#components/open-url";
import { CreateInstallCommand } from "../commands/create-install-command";
import { CreateServer } from "../commands/create-server";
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

const AddServerDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedOffer: { provider: CloudProvider },
	SucceededCreateServer: { authorizeUrl: Schema.NullOr(Schema.String) },
	SucceededCreateInstallCommand: { command: Schema.String },
	ClickedCopy: {},
	CompletedCopy: { isCopied: Schema.Boolean },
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
		$.set({ command: null, isCopied: false, error: null }).run(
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
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { command, isCopied, error }) => {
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
									server.name,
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
		CreateInstallCommand.layer,
	]),
);

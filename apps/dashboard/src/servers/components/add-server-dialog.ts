import { CONNECTION_HELP_URL, type Server } from "@foliumhq/api/server";
import { Button } from "@foliumhq/ui/components/button";
import { ButtonLink } from "@foliumhq/ui/components/button-link";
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
import { ArrowUpRight, Pencil, Server as ServerIcon, Trash2 } from "lucide";
import { formatDay } from "#components/format-day";
import { WatchPlan } from "#plans/queries/watch-plan";
import { RestoreServer } from "../commands/restore-server";
import { WatchDeletedServers } from "../queries/watch-deleted-servers";
import { WatchRefusedServers } from "../queries/watch-refused-servers";
import { WatchServerLinks } from "../queries/watch-server-links";
import { WatchServers } from "../queries/watch-servers";
import { serverStatuses } from "../server-statuses";
import { DeleteServerDialog, ServerDeletion } from "./delete-server-dialog";
import { providerNames, ServerPicker } from "./server-picker";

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
		error: Schema.NullOr(Schema.String),
		deletion: Schema.NullOr(ServerDeletion),
		renaming: Schema.NullOr(
			Schema.Struct({ serverId: Schema.String, name: Schema.String }),
		),
	}),
	message: AddServerDialogMessage,
	events: AddServerDialogEvents,
	queries: {
		servers: {
			query: WatchServers,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
		links: {
			query: WatchServerLinks,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
		refused: {
			query: WatchRefusedServers,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
		deleted: {
			query: WatchDeletedServers,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
		plan: {
			query: WatchPlan,
			args: ({ props }) => ({ organizationId: props.organizationId }),
		},
	},
}).make({
	init: () => ({ error: null, deletion: null, renaming: null }),
	update: {
		RequestedCloseDialog: ($) => $.emit(AddServerDialogEvents.RequestedClose()),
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
	view: (h, { error, deletion, renaming }) => {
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
		const deleted = AsyncResult.isSuccess(h.queries.deleted)
			? h.queries.deleted.value
			: [];
		const links = AsyncResult.isSuccess(h.queries.links)
			? h.queries.links.value
			: [];
		const refused = AsyncResult.isSuccess(h.queries.refused)
			? h.queries.refused.value
			: [];
		const problems = [
			...links.flatMap(({ serverIds, problem }) =>
				problem === null ? [] : [{ key: serverIds.join("-"), problem }],
			),
			...refused.map(({ id, problem }) => ({ key: id, problem })),
		];
		const plan = AsyncResult.isSuccess(h.queries.plan)
			? h.queries.plan.value
			: null;
		const isFull = plan !== null && plan.serverCount >= plan.serverLimit;
		const problem = error ?? h.props.renameError;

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
				...problems.map(({ key, problem }) =>
					h.p
						.key(key)
						.class("dialog-status")
						.attr("role", "status")
						.children(
							StatusDot(h, { status: "failed" }),
							h.span(problem),
							ButtonLink(h, {
								href: CONNECTION_HELP_URL,
								variant: "outline",
								size: "sm",
							})
								.attrs({ target: "_blank", rel: "noreferrer" })
								.children("Learn more", Icon(h, { icon: ArrowUpRight })),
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
				ServerPicker(h, {
					key: "picker",
					props: { organizationId: h.props.organizationId },
				}),
				(problem !== null || !isFull) &&
					h.p
						.key("status")
						.class("dialog-status")
						.attr("role", "status")
						.children(
							problem ?? [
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
		WatchServers.layer,
		WatchServerLinks.layer,
		WatchRefusedServers.layer,
		WatchDeletedServers.layer,
		WatchPlan.layer,
		RestoreServer.layer,
	]),
);

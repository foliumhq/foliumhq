import type { ServerService } from "@foliumhq/api/server";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ConfirmDialog } from "#components/confirm-dialog";
import { serviceIcons } from "#projects/components/canvas/service-icons";
import { DeleteServer } from "../commands/delete-server";
import { PurgeServer } from "../commands/purge-server";
import { WatchServerServices } from "../queries/watch-server-services";

export const ServerDeletion = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	isForGood: Schema.Boolean,
});

const outcomes: Record<ServerService["outcome"], string> = {
	deleted: "Deleted too, with its data",
	stops: "Stops, because its database is here",
	moves: "Restarts on another server",
	waits: "Stops until you add a server",
};

const DeleteServerDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedDelete: {},
	SucceededDelete: {},
	FailedDelete: {},
});

const DeleteServerDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const finish = Command.match({
	onSuccess: () => DeleteServerDialogMessage.SucceededDelete(),
	onFailure: () => DeleteServerDialogMessage.FailedDelete(),
});

const DeleteServerDialogNoDeps = Html.component({
	name: "DeleteServerDialog",
	props: ServerDeletion,
	model: Schema.Struct({ hasFailed: Schema.Boolean }),
	message: DeleteServerDialogMessage,
	events: DeleteServerDialogEvents,
	queries: {
		services: {
			query: WatchServerServices,
			args: ({ props }) =>
				props.isForGood ? undefined : { serverId: props.id },
		},
	},
}).make({
	init: () => ({ hasFailed: false }),
	update: {
		RequestedCloseDialog: ($) =>
			$.emit(DeleteServerDialogEvents.RequestedClose()),
		ClickedDelete: ($) => {
			const { id: serverId, isForGood } = $.props;
			const cleared = $.evolve({ hasFailed: false });
			return isForGood
				? cleared.run(PurgeServer.make({ serverId }).pipe(finish))
				: cleared.run(DeleteServer.make({ serverId }).pipe(finish));
		},
		SucceededDelete: ($) => $.emit(DeleteServerDialogEvents.RequestedClose()),
		FailedDelete: ($) => $.evolve({ hasFailed: true }),
	},
	view: (h, { hasFailed }) => {
		const { name, isForGood } = h.props;
		const isLoading = !isForGood && !AsyncResult.isSuccess(h.queries.services);
		const services = AsyncResult.isSuccess(h.queries.services)
			? h.queries.services.value
			: [];

		return ConfirmDialog(h, {
			key: "delete-server",
			title: isForGood ? `Delete ${name} for good?` : `Delete ${name}?`,
			action: isForGood ? "Delete for good" : "Delete",
			error: hasFailed ? "Couldn’t delete it. Try again." : null,
			isRunning:
				isLoading || h.isRunning(DeleteServer) || h.isRunning(PurgeServer),
			onConfirm: DeleteServerDialogMessage.ClickedDelete(),
			onRequestClose: DeleteServerDialogMessage.RequestedCloseDialog(),
			children: [
				h.ul.class("dialog-list").children(
					services.map(({ id, name, kind, project, outcome }) =>
						h.li
							.key(id)
							.class("dialog-row")
							.children(
								Icon(h, { icon: serviceIcons[kind] }),
								name,
								h.small(project),
								h.span
									.class("row-end")
									.attr("data-outcome", outcome)
									.children(outcomes[outcome]),
							),
					),
				),
				h.p
					.class("dialog-text")
					.children(
						isForGood
							? "You won’t be able to get it or its databases back."
							: "For 7 days you can restore it from Servers, with its databases.",
					),
			],
		});
	},
});

export const DeleteServerDialog = DeleteServerDialogNoDeps.pipe(
	Component.provide([
		WatchServerServices.layer,
		DeleteServer.layer,
		PurgeServer.layer,
	]),
);

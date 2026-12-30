import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ConfirmDialog } from "#components/confirm-dialog";
import { DeleteOrganization } from "../commands/delete-organization";

const DeleteOrganizationDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedDelete: {},
	FailedDeleteOrganization: { reason: Schema.String },
});

const DeleteOrganizationDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const DeleteOrganizationDialogNoDeps = Html.component({
	name: "DeleteOrganizationDialog",
	props: Schema.Struct({ id: Schema.String, name: Schema.String }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: DeleteOrganizationDialogMessage,
	events: DeleteOrganizationDialogEvents,
}).make({
	init: () => ({ error: null }),
	update: {
		RequestedCloseDialog: ($) =>
			$.emit(DeleteOrganizationDialogEvents.RequestedClose()),
		ClickedDelete: ($) =>
			$.evolve({ error: null }).run(
				DeleteOrganization.make({ organizationId: $.props.id }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							DeleteOrganizationDialogMessage.FailedDeleteOrganization({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			),
		FailedDeleteOrganization: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { error }) =>
		ConfirmDialog(h, {
			key: "delete-organization",
			title: `Delete ${h.props.name}?`,
			action: "Delete",
			error,
			isRunning: h.isRunning(DeleteOrganization),
			onConfirm: DeleteOrganizationDialogMessage.ClickedDelete(),
			onRequestClose: DeleteOrganizationDialogMessage.RequestedCloseDialog(),
			children: [
				h.p
					.class("dialog-text")
					.children("Everyone in it loses access. You can’t undo this."),
			],
		}),
});

export const DeleteOrganizationDialog = DeleteOrganizationDialogNoDeps.pipe(
	Component.provide(DeleteOrganization.layer),
);

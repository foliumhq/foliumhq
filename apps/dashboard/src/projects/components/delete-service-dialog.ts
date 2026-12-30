import { DatabaseHost, databaseHostNames } from "@foliumhq/api/hosting";
import { ServiceKind } from "@foliumhq/api/project";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ConfirmDialog } from "#components/confirm-dialog";
import { DeleteService } from "../commands/delete-service";
import { PurgeService } from "../commands/purge-service";

export const ServiceDeletion = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	kind: ServiceKind,
	host: Schema.NullOr(DatabaseHost),
	isForGood: Schema.Boolean,
});

type ServiceDeletion = typeof ServiceDeletion.Type;

function getWarning({ name, kind, host, isForGood }: ServiceDeletion) {
	if (host !== null) {
		return `It leaves this project, but stays on ${databaseHostNames[host]}. Delete it there too to stop paying for it.`;
	}
	const isDatabase = kind === "database";
	if (isForGood) {
		return `You won’t be able to get ${isDatabase ? `${name} and its data` : name} back.`;
	}
	const kept = isDatabase ? "data" : "variables and domains";
	return `It stops now. For 7 days you can restore it from Add, with its ${kept}.`;
}

const DeleteServiceDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedDelete: {},
	SucceededDelete: {},
	FailedDelete: {},
});

const DeleteServiceDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const finish = Command.match({
	onSuccess: () => DeleteServiceDialogMessage.SucceededDelete(),
	onFailure: () => DeleteServiceDialogMessage.FailedDelete(),
});

const DeleteServiceDialogNoDeps = Html.component({
	name: "DeleteServiceDialog",
	props: ServiceDeletion,
	model: Schema.Struct({ hasFailed: Schema.Boolean }),
	message: DeleteServiceDialogMessage,
	events: DeleteServiceDialogEvents,
}).make({
	init: () => ({ hasFailed: false }),
	update: {
		RequestedCloseDialog: ($) =>
			$.emit(DeleteServiceDialogEvents.RequestedClose()),
		ClickedDelete: ($) => {
			const { id: serviceId, isForGood } = $.props;
			const cleared = $.evolve({ hasFailed: false });
			return isForGood
				? cleared.run(PurgeService.make({ serviceId }).pipe(finish))
				: cleared.run(DeleteService.make({ serviceId }).pipe(finish));
		},
		SucceededDelete: ($) => $.emit(DeleteServiceDialogEvents.RequestedClose()),
		FailedDelete: ($) => $.evolve({ hasFailed: true }),
	},
	view: (h, { hasFailed }) => {
		const { name, isForGood } = h.props;

		return ConfirmDialog(h, {
			key: "delete-service",
			title: isForGood ? `Delete ${name} for good?` : `Delete ${name}?`,
			action: isForGood ? "Delete for good" : "Delete",
			error: hasFailed ? "Couldn’t delete it. Try again." : null,
			isRunning: h.isRunning(DeleteService) || h.isRunning(PurgeService),
			onConfirm: DeleteServiceDialogMessage.ClickedDelete(),
			onRequestClose: DeleteServiceDialogMessage.RequestedCloseDialog(),
			children: [h.p.class("dialog-text").children(getWarning(h.props))],
		});
	},
});

export const DeleteServiceDialog = DeleteServiceDialogNoDeps.pipe(
	Component.provide([DeleteService.layer, PurgeService.layer]),
);

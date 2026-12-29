import { Project } from "@foliumhq/api/project";
import { getServiceDomain } from "@foliumhq/api/service-status";
import { Button } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DeleteProject } from "../commands/delete-project";

const DeleteProjectDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	ClickedDelete: {},
	SucceededDeleteProject: {},
	FailedDeleteProject: {},
});

const DeleteProjectDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	Deleted: {},
});

function getConsequences({ services }: Project) {
	const domains = services.flatMap(
		(service) => getServiceDomain(service) ?? [],
	);
	const stop =
		services.length === 1
			? "Its service stops"
			: `Its ${services.length} services stop`;
	const offline = `${domains.join(", ")} ${domains.length === 1 ? "goes" : "go"} offline`;
	const hasDatabase = services.some(({ kind }) => kind === "database");
	return [
		domains.length === 0 ? `${stop}.` : `${stop} and ${offline}.`,
		hasDatabase ? "Database files stay on your servers." : "",
	].join(" ");
}

const DeleteProjectDialogNoDeps = Html.component({
	name: "DeleteProjectDialog",
	props: Schema.Struct({ project: Project }),
	model: Schema.Struct({ hasFailed: Schema.Boolean }),
	message: DeleteProjectDialogMessage,
	events: DeleteProjectDialogEvents,
}).make({
	init: () => ({ hasFailed: false }),
	update: {
		RequestedCloseDialog: ($) =>
			$.emit(DeleteProjectDialogEvents.RequestedClose()),
		ClickedDelete: ($) =>
			$.evolve({ hasFailed: false }).run(
				DeleteProject.make({ projectId: $.props.project.id }).pipe(
					Command.match({
						onSuccess: () =>
							DeleteProjectDialogMessage.SucceededDeleteProject(),
						onFailure: () => DeleteProjectDialogMessage.FailedDeleteProject(),
					}),
				),
			),
		SucceededDeleteProject: ($) => $.emit(DeleteProjectDialogEvents.Deleted()),
		FailedDeleteProject: ($) => $.evolve({ hasFailed: true }),
	},
	view: (h, { hasFailed }) => {
		const { project } = h.props;

		return Dialog(h, {
			key: "delete-project",
			title: `Delete ${project.name}?`,
			isOpen: true,
			onRequestClose: DeleteProjectDialogMessage.RequestedCloseDialog(),
			children: [
				project.services.length > 0 &&
					h.p.class("dialog-text").children(getConsequences(project)),
				hasFailed &&
					h.p
						.class("dialog-error")
						.attr("role", "alert")
						.children("Couldn’t reach Folium. Try again."),
				h.div.class("dialog-actions").children(
					Button(h, {
						variant: "outline",
						size: "sm",
						onPress: DeleteProjectDialogMessage.RequestedCloseDialog(),
					}).children("Cancel"),
					Button(h, {
						variant: "destructive",
						size: "sm",
						disabled: h.isRunning(DeleteProject),
						onPress: DeleteProjectDialogMessage.ClickedDelete(),
					}).children("Delete"),
				),
			],
		});
	},
});

export const DeleteProjectDialog = DeleteProjectDialogNoDeps.pipe(
	Component.provide(DeleteProject.layer),
);

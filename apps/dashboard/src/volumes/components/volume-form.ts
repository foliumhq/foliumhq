import { Service } from "@foliumhq/api/project";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ChevronDown } from "lucide";
import { ConfirmDialog } from "#components/confirm-dialog";
import { DeleteVolume } from "../commands/delete-volume";
import { SetVolume } from "../commands/set-volume";
import { getFailure } from "../get-failure";

const VolumeFormMessage = UiSchema.TaggedEnum({
	UpdatedPath: { path: Schema.String },
	ChangedKind: { isFile: Schema.Boolean },
	SubmittedVolume: {},
	ClickedDelete: {},
	RequestedCloseDelete: {},
	ConfirmedDelete: {},
	FailedRequest: { reason: Schema.String },
});

const VolumeFormNoDeps = Html.component({
	name: "VolumeForm",
	props: Schema.Struct({ service: Service }),
	model: Schema.Struct({
		path: Schema.String,
		isFile: Schema.Boolean,
		isDeleting: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: VolumeFormMessage,
}).make({
	init: ({
		props: {
			service: { volume },
		},
	}) => ({
		path: volume?.path ?? "",
		isFile: volume?.isFile ?? false,
		isDeleting: false,
		error: null,
	}),
	update: {
		UpdatedPath: ($, { path }) => $.evolve({ path, error: null }),
		ChangedKind: ($, { isFile }) => $.evolve({ isFile, error: null }),
		SubmittedVolume: ($) => {
			const { path, isFile } = $.model;
			return $.evolve({ error: null }).run(
				SetVolume.make({
					serviceId: $.props.service.id,
					volume: { path: path.trim(), isFile },
				}).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							VolumeFormMessage.FailedRequest({ reason: getFailure(error) }),
					}),
				),
			);
		},
		ClickedDelete: ($) => $.evolve({ isDeleting: true, error: null }),
		RequestedCloseDelete: ($) => $.evolve({ isDeleting: false }),
		ConfirmedDelete: ($) =>
			$.evolve({ error: null }).run(
				DeleteVolume.make({ serviceId: $.props.service.id }).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							VolumeFormMessage.FailedRequest({ reason: getFailure(error) }),
					}),
				),
			),
		FailedRequest: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { path, isFile, isDeleting, error }) => {
		const { name, volume } = h.props.service;
		const isUnchanged = path === volume?.path && isFile === volume.isFile;

		return h.form
			.class("drawer-pane")
			.on("submit", VolumeFormMessage.SubmittedVolume())
			.children(
				h.div.class("port-fields").children(
					h.label.children(
						isFile ? "File to keep" : "Folder to keep",
						h.input
							.attrs({
								placeholder: isFile ? "/app/config.yml" : "/data",
								autocomplete: "off",
								autocapitalize: "off",
								spellcheck: "false",
								required: "",
							})
							.value(path)
							.on("input", ({ value }) =>
								VolumeFormMessage.UpdatedPath({ path: value }),
							),
					),
					h.div.class("dialog-select").children(
						h.select
							.attr("aria-label", "What to keep")
							.value(isFile ? "file" : "folder")
							.on("change", ({ value }) =>
								VolumeFormMessage.ChangedKind({ isFile: value === "file" }),
							)
							.children(
								h.option.attr("value", "folder").children("Folder"),
								h.option.attr("value", "file").children("File"),
							),
						Icon(h, { icon: ChevronDown }),
					),
				),
				h.div.class("drawer-pane-actions").children(
					h.button
						.class(buttonVariants({ size: "sm" }))
						.attr("type", "submit")
						.disabled(isUnchanged || h.isRunning(SetVolume))
						.children(
							volume === null ? "Add and redeploy" : "Save and redeploy",
						),
					error !== null &&
						!isDeleting &&
						h.p.class("form-error").attr("role", "alert").children(error),
					volume !== null &&
						Button(h, {
							variant: "outline",
							size: "sm",
							class: "delete-service",
							onPress: VolumeFormMessage.ClickedDelete(),
						}).children("Delete volume"),
				),
				isDeleting &&
					volume !== null &&
					ConfirmDialog(h, {
						key: "delete-volume",
						title: `Delete the volume of ${name}?`,
						action: "Delete",
						error,
						isRunning: h.isRunning(DeleteVolume),
						onConfirm: VolumeFormMessage.ConfirmedDelete(),
						onRequestClose: VolumeFormMessage.RequestedCloseDelete(),
						children: [
							h.p
								.class("dialog-text")
								.children(
									`${name} restarts without it, and you won’t be able to get what’s in ${volume.path} back.`,
								),
						],
					}),
			);
	},
});

export const VolumeForm = VolumeFormNoDeps.pipe(
	Component.provide([SetVolume.layer, DeleteVolume.layer]),
);

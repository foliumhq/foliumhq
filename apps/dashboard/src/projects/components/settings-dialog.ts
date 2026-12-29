import { Service } from "@foliumhq/api/project";
import { buttonVariants } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { SetSettings } from "../commands/set-settings";

const getBranch = (source: Service["source"]) =>
	source._tag === "Repo" ? source.branch : "";

const SettingsDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	UpdatedBranch: { branch: Schema.String },
	UpdatedStartCommand: { startCommand: Schema.String },
	UpdatedHealthPath: { healthPath: Schema.String },
	SubmittedSettings: {},
	SucceededSetSettings: {},
	FailedSetSettings: { reason: Schema.String },
});

const SettingsDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const SettingsDialogNoDeps = Html.component({
	name: "SettingsDialog",
	props: Schema.Struct({ service: Service }),
	model: Schema.Struct({
		branch: Schema.String,
		startCommand: Schema.String,
		healthPath: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	message: SettingsDialogMessage,
	events: SettingsDialogEvents,
}).make({
	init: ({
		props: {
			service: { settings, source },
		},
	}) => ({
		branch: getBranch(source),
		startCommand: settings.startCommand ?? "",
		healthPath: settings.healthPath ?? "",
		error: null,
	}),
	update: {
		RequestedCloseDialog: ($) => $.emit(SettingsDialogEvents.RequestedClose()),
		UpdatedBranch: ($, { branch }) => $.evolve({ branch, error: null }),
		UpdatedStartCommand: ($, { startCommand }) =>
			$.evolve({ startCommand, error: null }),
		UpdatedHealthPath: ($, { healthPath }) =>
			$.evolve({ healthPath, error: null }),
		SubmittedSettings: ($) =>
			$.evolve({ error: null }).run(
				SetSettings.make({
					serviceId: $.props.service.id,
					branch: $.model.branch,
					settings: {
						startCommand: $.model.startCommand,
						healthPath: $.model.healthPath,
					},
				}).pipe(
					Command.match({
						onSuccess: () => SettingsDialogMessage.SucceededSetSettings(),
						onFailure: (error) =>
							SettingsDialogMessage.FailedSetSettings({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			),
		SucceededSetSettings: ($) => $.emit(SettingsDialogEvents.RequestedClose()),
		FailedSetSettings: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { branch, startCommand, healthPath, error }) => {
		const { settings, source, deploysOnPush } = h.props.service;
		const isUnchanged =
			branch === getBranch(source) &&
			startCommand === (settings.startCommand ?? "") &&
			healthPath === (settings.healthPath ?? "");

		return Dialog(h, {
			key: "settings",
			title: "Settings",
			isOpen: true,
			onRequestClose: SettingsDialogMessage.RequestedCloseDialog(),
			children: [
				h.form
					.class("dialog-settings")
					.on("submit", SettingsDialogMessage.SubmittedSettings())
					.children(
						source._tag === "Repo" &&
							h.label.children(
								"Branch",
								h.input
									.attrs({
										autocomplete: "off",
										autocapitalize: "off",
										spellcheck: "false",
										required: "",
									})
									.value(branch)
									.on("input", ({ value }) =>
										SettingsDialogMessage.UpdatedBranch({ branch: value }),
									),
							),
						source._tag === "Repo" &&
							!deploysOnPush &&
							h.a
								.class("dialog-hint")
								.attrs({ href: "/api/github/connect", rel: "external" })
								.children("Add this repo from GitHub to deploy every push"),
						h.label.children(
							"Start command",
							h.input
								.attrs({
									placeholder: "Automatic",
									autocomplete: "off",
									autocapitalize: "off",
									spellcheck: "false",
								})
								.value(startCommand)
								.on("input", ({ value }) =>
									SettingsDialogMessage.UpdatedStartCommand({
										startCommand: value,
									}),
								),
						),
						h.label.children(
							"Health check",
							h.input
								.attrs({
									placeholder: "/",
									autocomplete: "off",
									autocapitalize: "off",
									spellcheck: "false",
								})
								.value(healthPath)
								.on("input", ({ value }) =>
									SettingsDialogMessage.UpdatedHealthPath({
										healthPath: value,
									}),
								),
						),
						error !== null &&
							h.p.class("dialog-error").attr("role", "alert").children(error),
						h.button
							.class(buttonVariants({ size: "sm" }))
							.attr("type", "submit")
							.disabled(isUnchanged || h.isRunning(SetSettings))
							.children("Save and redeploy"),
					),
			],
		});
	},
});

export const SettingsDialog = SettingsDialogNoDeps.pipe(
	Component.provide([SetSettings.layer]),
);

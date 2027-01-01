import { Service } from "@foliumhq/api/project";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Check, Copy } from "lucide";
import { CopyText } from "#components/copy-text";
import { SetSettings } from "../commands/set-settings";

const getBranch = (source: Service["source"]) =>
	source._tag === "Repo" ? source.branch : "";

const SettingsFormMessage = UiSchema.TaggedEnum({
	UpdatedBranch: { branch: Schema.String },
	UpdatedStartCommand: { startCommand: Schema.String },
	UpdatedHealthPath: { healthPath: Schema.String },
	SubmittedSettings: {},
	SucceededSetSettings: {},
	FailedSetSettings: { reason: Schema.String },
	ClickedCopy: { address: Schema.String },
	CompletedCopy: { isCopied: Schema.Boolean },
	ClickedDelete: {},
});

const SettingsFormEvents = UiSchema.TaggedEnum({
	RequestedDelete: {},
});

const SettingsFormNoDeps = Html.component({
	name: "SettingsForm",
	props: Schema.Struct({ service: Service }),
	model: Schema.Struct({
		branch: Schema.String,
		startCommand: Schema.String,
		healthPath: Schema.String,
		isCopied: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: SettingsFormMessage,
	events: SettingsFormEvents,
}).make({
	init: ({
		props: {
			service: { settings, source },
		},
	}) => ({
		branch: getBranch(source),
		startCommand: settings.startCommand ?? "",
		healthPath: settings.healthPath ?? "",
		isCopied: false,
		error: null,
	}),
	update: {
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
						onSuccess: () => SettingsFormMessage.SucceededSetSettings(),
						onFailure: (error) =>
							SettingsFormMessage.FailedSetSettings({
								reason:
									error._tag === "Unavailable"
										? error.message
										: "Couldn’t reach Folium. Try again.",
							}),
					}),
				),
			),
		SucceededSetSettings: ($) =>
			$.evolve({
				branch: (branch) => branch.trim(),
				startCommand: (startCommand) => startCommand.trim(),
				healthPath: (healthPath) => healthPath.trim(),
			}),
		FailedSetSettings: ($, { reason }) => $.evolve({ error: reason }),
		ClickedCopy: ($, { address }) =>
			$.run(
				CopyText.make({ text: address }).pipe(
					Command.map((isCopied) =>
						SettingsFormMessage.CompletedCopy({ isCopied }),
					),
				),
			),
		CompletedCopy: ($, { isCopied }) => $.evolve({ isCopied }),
		ClickedDelete: ($) => $.emit(SettingsFormEvents.RequestedDelete()),
	},
	view: (h, { branch, startCommand, healthPath, isCopied, error }) => {
		const { name, settings, source, deploysOnPush, internalAddress } =
			h.props.service;
		const isUnchanged =
			branch === getBranch(source) &&
			startCommand === (settings.startCommand ?? "") &&
			healthPath === (settings.healthPath ?? "");

		return h.form
			.class("drawer-pane")
			.on("submit", SettingsFormMessage.SubmittedSettings())
			.children(
				internalAddress !== null &&
					source._tag !== "Database" && [
						h.p.class("drawer-pane-label").children("Internal address"),
						Button(h, {
							variant: "ghost",
							size: "none",
							class: "internal-address",
							onPress: SettingsFormMessage.ClickedCopy({
								address: internalAddress,
							}),
						})
							.attr("aria-label", `Copy ${internalAddress}`)
							.children(
								internalAddress,
								Icon(h, { icon: isCopied ? Check : Copy }),
							),
					],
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
								SettingsFormMessage.UpdatedBranch({ branch: value }),
							),
					),
				source._tag === "Repo" &&
					!deploysOnPush &&
					h.a
						.class("drawer-pane-hint")
						.attrs({
							href: `/api/github/connect?repo=${source.repo}`,
							rel: "external",
						})
						.children("Add this repo from GitHub to deploy every push"),
				source._tag !== "Database" && [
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
								SettingsFormMessage.UpdatedStartCommand({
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
								SettingsFormMessage.UpdatedHealthPath({
									healthPath: value,
								}),
							),
					),
				],
				h.div.class("drawer-pane-actions").children(
					source._tag !== "Database" &&
						h.button
							.class(buttonVariants({ size: "sm" }))
							.attr("type", "submit")
							.disabled(isUnchanged || h.isRunning(SetSettings))
							.children("Save and redeploy"),
					error !== null &&
						h.p.class("form-error").attr("role", "alert").children(error),
					Button(h, {
						variant: "outline",
						size: "sm",
						class: "delete-service",
						onPress: SettingsFormMessage.ClickedDelete(),
					}).children(`Delete ${name}`),
				),
			);
	},
});

export const SettingsForm = SettingsFormNoDeps.pipe(
	Component.provide([SetSettings.layer]),
);

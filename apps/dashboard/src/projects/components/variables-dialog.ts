import { buttonVariants } from "@foliumhq/ui/components/button";
import { Dialog } from "@foliumhq/ui/components/dialog";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { SetVariables } from "../commands/set-variables";
import { WatchReferences } from "../queries/watch-references";
import { WatchVariables } from "../queries/watch-variables";

const EditorRef = Html.ref("VariablesEditor", "textarea");

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const UNFINISHED_REFERENCE = /\$\{\{([^{}\n]*)$/m;

const VariablesDialogMessage = UiSchema.TaggedEnum({
	RequestedCloseDialog: {},
	UpdatedVariables: { variables: Schema.String },
	ClickedReference: { variables: Schema.String },
	SubmittedVariables: { variables: Schema.String },
	SucceededSetVariables: {},
	FailedSetVariables: { reason: Schema.String },
});

const VariablesDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
});

const VariablesDialogNoDeps = Html.component({
	name: "VariablesDialog",
	props: Schema.Struct({ serviceId: Schema.String }),
	model: Schema.Struct({
		edited: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: VariablesDialogMessage,
	events: VariablesDialogEvents,
	queries: {
		variables: {
			query: WatchVariables,
			args: ({ props }) => ({ serviceId: props.serviceId }),
		},
		references: {
			query: WatchReferences,
			args: ({ props }) => ({ serviceId: props.serviceId }),
		},
	},
}).make({
	init: () => ({ edited: null, error: null }),
	update: {
		RequestedCloseDialog: ($) => $.emit(VariablesDialogEvents.RequestedClose()),
		UpdatedVariables: ($, { variables }) =>
			$.evolve({ edited: variables, error: null }),
		ClickedReference: ($, { variables }) =>
			$.evolve({ edited: variables, error: null }).run(
				HtmlCommand.Focus.make({ ref: EditorRef }).pipe(Command.asNoop),
			),
		SubmittedVariables: ($, { variables }) =>
			$.evolve({ error: null }).run(
				SetVariables.make({
					serviceId: $.props.serviceId,
					variables,
				}).pipe(
					Command.match({
						onSuccess: () => VariablesDialogMessage.SucceededSetVariables(),
						onFailure: (error) =>
							VariablesDialogMessage.FailedSetVariables({
								reason:
									error._tag === "Unavailable" ? error.message : UNREACHABLE,
							}),
					}),
				),
			),
		SucceededSetVariables: ($) =>
			$.emit(VariablesDialogEvents.RequestedClose()),
		FailedSetVariables: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { edited, error }) => {
		const saved = AsyncResult.isSuccess(h.queries.variables)
			? h.queries.variables.value
			: null;
		const variables = edited ?? saved ?? "";
		const [, typed] = UNFINISHED_REFERENCE.exec(variables) ?? [];
		const suggestions =
			typed !== undefined && AsyncResult.isSuccess(h.queries.references)
				? h.queries.references.value.filter(({ service, variable }) =>
						`${service}.${variable}`
							.toLowerCase()
							.includes(typed.trim().toLowerCase()),
					)
				: [];
		const hasFailedToLoad = AsyncResult.isFailure(h.queries.variables);

		return Dialog(h, {
			key: "variables",
			title: "Variables",
			isOpen: true,
			onRequestClose: VariablesDialogMessage.RequestedCloseDialog(),
			children: [
				h.form
					.class("dialog-variables")
					.on(
						"submit",
						VariablesDialogMessage.SubmittedVariables({ variables }),
					)
					.children(
						h.textarea
							.ref(EditorRef)
							.attrs({
								"aria-label": "Variables",
								placeholder: "NAME=value",
								autocomplete: "off",
								autocapitalize: "off",
								spellcheck: "false",
							})
							.disabled(saved === null)
							.value(variables)
							.on("input", ({ value }) =>
								VariablesDialogMessage.UpdatedVariables({ variables: value }),
							),
						suggestions.length > 0 &&
							h.div
								.class("dialog-references")
								.attrs({ role: "group", "aria-label": "Values you can use" })
								.children(
									suggestions.map(({ service, variable, reference }) =>
										h.button
											.key(reference)
											.attr("type", "button")
											.on(
												"click",
												VariablesDialogMessage.ClickedReference({
													variables: variables.replace(
														UNFINISHED_REFERENCE,
														() => reference,
													),
												}),
											)
											.children(h.span(service), variable),
									),
								),
						(error !== null || hasFailedToLoad) &&
							h.p
								.class("dialog-error")
								.attr("role", "alert")
								.children(error ?? UNREACHABLE),
						h.button
							.class(buttonVariants({ size: "sm" }))
							.attr("type", "submit")
							.disabled(
								saved === null ||
									variables === saved ||
									h.isRunning(SetVariables),
							)
							.children("Save and redeploy"),
					),
			],
		});
	},
});

export const VariablesDialog = VariablesDialogNoDeps.pipe(
	Component.provide([
		WatchVariables.layer,
		WatchReferences.layer,
		SetVariables.layer,
	]),
);

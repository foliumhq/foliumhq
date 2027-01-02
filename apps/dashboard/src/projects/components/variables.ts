import { Variable } from "@foliumhq/api/project";
import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Icon } from "@foliumhq/ui/components/icon";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Plus } from "lucide";
import { CopyText } from "#components/copy-text";
import { EditVariables } from "../commands/edit-variables";
import { GenerateSecret } from "../commands/generate-secret";
import { WatchSuggestions } from "../queries/watch-suggestions";
import { WatchVariableList } from "../queries/watch-variable-list";
import { ValueEditor } from "./value-editor";

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const VariablesMessage = UiSchema.TaggedEnum({
	ChangedVariables: { variables: Schema.Array(Variable) },
	ClickedVariable: { name: Schema.String },
	ClickedNew: {},
	ClickedSuggestion: { name: Schema.String },
	ClickedGenerate: { name: Schema.String, length: Schema.Int },
	UpdatedDraft: { name: Schema.String, value: Schema.String },
	SubmittedVariable: {
		name: Schema.String,
		value: Schema.String,
		replaces: Schema.NullOr(Schema.String),
	},
	ClickedRemove: { name: Schema.String },
	SucceededEditVariables: { name: Schema.NullOr(Schema.String) },
	FailedEditVariables: { reason: Schema.String },
	ClickedCopy: { value: Schema.String },
	CompletedCopy: { isCopied: Schema.Boolean },
	ClickedRawEditor: {},
});

const VariablesEvents = UiSchema.TaggedEnum({
	RequestedRawEditor: {},
});

const VariablesNoDeps = Html.component({
	name: "Variables",
	props: Schema.Struct({ serviceId: Schema.String }),
	model: Schema.Struct({
		selected: Schema.NullOr(Schema.String),
		draft: Schema.NullOr(Variable),
		isCopied: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: VariablesMessage,
	events: VariablesEvents,
	queries: {
		variables: {
			query: WatchVariableList,
			args: ({ props }) => ({ serviceId: props.serviceId }),
			onChange: (result) =>
				AsyncResult.isSuccess(result)
					? VariablesMessage.ChangedVariables({ variables: result.value })
					: undefined,
		},
		suggestions: {
			query: WatchSuggestions,
			args: ({ props }) => ({ serviceId: props.serviceId }),
		},
	},
}).make({
	init: () => ({
		selected: null,
		draft: null,
		isCopied: false,
		error: null,
	}),
	update: ($, message) => {
		const edit = (
			set: Record<string, string>,
			remove: ReadonlyArray<string>,
			name: string | null,
		) =>
			$.evolve({ error: null }).run(
				EditVariables.make({
					serviceId: $.props.serviceId,
					set,
					remove,
				}).pipe(
					Command.match({
						onSuccess: () => VariablesMessage.SucceededEditVariables({ name }),
						onFailure: (error) =>
							VariablesMessage.FailedEditVariables({
								reason:
									error._tag === "Unavailable" ? error.message : UNREACHABLE,
							}),
					}),
				),
			);

		const select = (selected: string | null) => ({
			selected,
			draft: null,
			isCopied: false,
			error: null,
		});

		return VariablesMessage.match(message, {
			ChangedVariables: ({ variables }) => {
				const { draft } = $.model;
				const isSaved =
					draft !== null &&
					variables.some(
						({ name, value }) => name === draft.name && value === draft.value,
					);
				return isSaved ? select(draft.name) : $.model;
			},
			ClickedVariable: ({ name }) => select(name),
			ClickedNew: () => select(null),
			ClickedSuggestion: ({ name }) => ({
				...select(null),
				draft: { name, value: "" },
			}),
			ClickedGenerate: ({ name, length }) =>
				$.run(
					GenerateSecret.make({ length }).pipe(
						Command.map((value) =>
							VariablesMessage.UpdatedDraft({ name, value }),
						),
					),
				),
			UpdatedDraft: (draft) =>
				$.evolve({ draft, isCopied: false, error: null }),
			SubmittedVariable: ({ name, value, replaces }) =>
				edit(
					{ [name]: value },
					replaces === null || replaces === name ? [] : [replaces],
					name,
				),
			ClickedRemove: ({ name }) =>
				edit({}, [name], null).evolve({ draft: null }),
			SucceededEditVariables: ({ name }) =>
				name !== null && $.model.draft?.name === name
					? $.evolve({ selected: name })
					: $.model,
			FailedEditVariables: ({ reason }) => $.evolve({ error: reason }),
			ClickedCopy: ({ value }) =>
				$.run(
					CopyText.make({ text: value }).pipe(
						Command.map((isCopied) =>
							VariablesMessage.CompletedCopy({ isCopied }),
						),
					),
				),
			CompletedCopy: ({ isCopied }) => $.evolve({ isCopied }),
			ClickedRawEditor: () => $.emit(VariablesEvents.RequestedRawEditor()),
		});
	},
	view: (h, { selected, draft, isCopied, error }) => {
		if (AsyncResult.isFailure(h.queries.variables)) {
			return h.p
				.class("drawer-pane form-error")
				.attr("role", "alert")
				.children(UNREACHABLE);
		}
		if (!AsyncResult.isSuccess(h.queries.variables))
			return h.div.class("drawer-split");

		const variables = h.queries.variables.value;
		const saved = variables.find(({ name }) => name === selected);
		const { name, value } = draft ?? saved ?? { name: "", value: "" };
		const suggestions = AsyncResult.isSuccess(h.queries.suggestions)
			? h.queries.suggestions.value
			: [];
		const suggestionGroups = [
			{
				id: "required",
				label: "Needed to run",
				suggestions: suggestions.filter(({ isRequired }) => isRequired),
			},
			{
				id: "found",
				label: "Found in your code",
				suggestions: suggestions.filter(({ isRequired }) => !isRequired),
			},
		];
		const suggested =
			saved === undefined
				? suggestions.find((suggestion) => suggestion.name === name)
				: undefined;
		const hasChanges =
			draft !== null &&
			(saved === undefined || name !== saved.name || value !== saved.value);
		const isSaving = h.isRunning(EditVariables);
		const isTaken = variables.some(
			(variable) => variable.name === name && variable !== saved,
		);

		return h.div.class("drawer-split").children(
			h.div
				.class("drawer-items")
				.attrs({ role: "group", "aria-label": "Variables" })
				.children(
					variables.map((variable) =>
						h.button
							.key(variable.name)
							.attrs({
								type: "button",
								"aria-current": variable === saved ? "true" : undefined,
							})
							.on(
								"click",
								VariablesMessage.ClickedVariable({ name: variable.name }),
							)
							.children(h.code(variable.name)),
					),
					h.button
						.attrs({
							type: "button",
							"aria-current":
								saved === undefined && suggested === undefined
									? "true"
									: undefined,
						})
						.on("click", VariablesMessage.ClickedNew())
						.children(Icon(h, { icon: Plus }), "New variable"),
					suggestionGroups.map(
						({ id, label, suggestions }) =>
							suggestions.length > 0 &&
							h.div
								.key(id)
								.class("suggestions")
								.attrs({ role: "group", "aria-labelledby": h.id(id) })
								.children(
									h.p.id(h.id(id)).children(label),
									suggestions.map((suggestion) =>
										h.button
											.key(suggestion.name)
											.attrs({
												type: "button",
												"aria-current":
													suggestion === suggested ? "true" : undefined,
											})
											.on(
												"click",
												VariablesMessage.ClickedSuggestion({
													name: suggestion.name,
												}),
											)
											.children(h.code(suggestion.name)),
									),
								),
					),
				),
			h.form
				.class("drawer-pane")
				.on(
					"submit",
					VariablesMessage.SubmittedVariable({
						name,
						value,
						replaces: saved === undefined ? null : saved.name,
					}),
				)
				.children(
					h.label.children(
						"Name",
						h.input
							.attrs({
								required: "",
								pattern: "[^\\s=#]+",
								placeholder: "NAME",
								autocomplete: "off",
								autocapitalize: "off",
								spellcheck: "false",
							})
							.value(name)
							.on("input", ({ value: typed }) =>
								VariablesMessage.UpdatedDraft({ name: typed, value }),
							),
					),
					suggested !== undefined &&
						h.a
							.class("drawer-pane-hint")
							.attrs({
								href: suggested.url,
								target: "_blank",
								rel: "noreferrer",
							})
							.children(suggested.place),
					h.label.children(
						"Value",
						ValueEditor(h, {
							key: "value",
							props: {
								serviceId: h.props.serviceId,
								label: "Value",
								value,
								name,
								isDisabled: false,
							},
							onEmit: {
								Updated: ({ value: typed }) =>
									VariablesMessage.UpdatedDraft({ name, value: typed }),
							},
						}),
					),
					h.div.class("drawer-pane-actions").children(
						h.button
							.class(buttonVariants({ size: "sm" }))
							.attr("type", "submit")
							.disabled(!hasChanges || isTaken || isSaving)
							.children("Save and redeploy"),
						suggested !== undefined &&
							suggested.secretLength !== null &&
							Button(h, {
								variant: "ghost",
								size: "sm",
								onPress: VariablesMessage.ClickedGenerate({
									name,
									length: suggested.secretLength,
								}),
							}).children("Generate"),
						saved !== undefined &&
							Button(h, {
								variant: "ghost",
								size: "sm",
								onPress: VariablesMessage.ClickedCopy({ value: saved.value }),
							}).children(isCopied ? "Copied" : "Copy"),
						saved !== undefined &&
							Button(h, {
								variant: "ghost",
								size: "sm",
								disabled: isSaving,
								onPress: VariablesMessage.ClickedRemove({ name: saved.name }),
							}).children("Remove"),
						(isTaken || error !== null) &&
							h.p
								.class("form-error")
								.attr("role", "alert")
								.children(isTaken ? `${name} already exists` : error),
						Button(h, {
							variant: "ghost",
							size: "sm",
							class: "ml-auto",
							onPress: VariablesMessage.ClickedRawEditor(),
						}).children("Raw editor"),
					),
				),
		);
	},
});

export const Variables = VariablesNoDeps.pipe(
	Component.provide([
		WatchVariableList.layer,
		WatchSuggestions.layer,
		EditVariables.layer,
	]),
);

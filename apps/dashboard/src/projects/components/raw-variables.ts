import { Button, buttonVariants } from "@foliumhq/ui/components/button";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { SetVariables } from "../commands/set-variables";
import { WatchVariables } from "../queries/watch-variables";
import { ValueEditor } from "./value-editor";

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const RawVariablesMessage = UiSchema.TaggedEnum({
	ChangedVariables: { variables: Schema.String },
	UpdatedVariables: { variables: Schema.String },
	SubmittedVariables: { variables: Schema.String },
	FailedSetVariables: { reason: Schema.String },
	ClickedList: {},
});

const RawVariablesEvents = UiSchema.TaggedEnum({
	RequestedList: {},
});

const RawVariablesNoDeps = Html.component({
	name: "RawVariables",
	props: Schema.Struct({ serviceId: Schema.String }),
	model: Schema.Struct({
		edited: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: RawVariablesMessage,
	events: RawVariablesEvents,
	queries: {
		variables: {
			query: WatchVariables,
			args: ({ props }) => ({ serviceId: props.serviceId }),
			onChange: (result) =>
				AsyncResult.isSuccess(result)
					? RawVariablesMessage.ChangedVariables({ variables: result.value })
					: undefined,
		},
	},
}).make({
	init: () => ({ edited: null, error: null }),
	update: {
		ChangedVariables: ($, { variables }) =>
			$.model.edited === variables ? $.evolve({ edited: null }) : $.model,
		UpdatedVariables: ($, { variables }) =>
			$.evolve({ edited: variables, error: null }),
		SubmittedVariables: ($, { variables }) =>
			$.evolve({ error: null }).run(
				SetVariables.make({
					serviceId: $.props.serviceId,
					variables,
				}).pipe(
					Command.match({
						onSuccess: () => Component.noop,
						onFailure: (error) =>
							RawVariablesMessage.FailedSetVariables({
								reason:
									error._tag === "Unavailable" ? error.message : UNREACHABLE,
							}),
					}),
				),
			),
		FailedSetVariables: ($, { reason }) => $.evolve({ error: reason }),
		ClickedList: ($) => $.emit(RawVariablesEvents.RequestedList()),
	},
	view: (h, { edited, error }) => {
		const saved = AsyncResult.isSuccess(h.queries.variables)
			? h.queries.variables.value
			: null;
		const variables = edited ?? saved ?? "";
		const hasFailedToLoad = AsyncResult.isFailure(h.queries.variables);

		return h.form
			.class("drawer-pane raw-variables")
			.on("submit", RawVariablesMessage.SubmittedVariables({ variables }))
			.children(
				ValueEditor(h, {
					key: "value",
					props: {
						serviceId: h.props.serviceId,
						label: "Variables",
						value: variables,
						name: null,
						placeholder: "NAME=value",
						isDisabled: saved === null,
					},
					onEmit: {
						Updated: ({ value }) =>
							RawVariablesMessage.UpdatedVariables({ variables: value }),
					},
				}),
				h.div.class("drawer-pane-actions").children(
					h.button
						.class(buttonVariants({ size: "sm" }))
						.attr("type", "submit")
						.disabled(
							saved === null ||
								variables === saved ||
								h.isRunning(SetVariables),
						)
						.children("Save and redeploy"),
					(error !== null || hasFailedToLoad) &&
						h.p
							.class("form-error")
							.attr("role", "alert")
							.children(error ?? UNREACHABLE),
					Button(h, {
						variant: "ghost",
						size: "sm",
						class: "ml-auto",
						onPress: RawVariablesMessage.ClickedList(),
					}).children("List"),
				),
			);
	},
});

export const RawVariables = RawVariablesNoDeps.pipe(
	Component.provide([WatchVariables.layer, SetVariables.layer]),
);

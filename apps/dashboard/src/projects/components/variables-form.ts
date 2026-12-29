import { buttonVariants } from "@foliumhq/ui/components/button";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { SetVariables } from "../commands/set-variables";
import { WatchVariables } from "../queries/watch-variables";

const UNREACHABLE = "Couldn’t reach Folium. Try again.";

const VariablesFormMessage = UiSchema.TaggedEnum({
	UpdatedVariables: { variables: Schema.String },
	SubmittedVariables: { variables: Schema.String },
	SucceededSetVariables: {},
	FailedSetVariables: { reason: Schema.String },
});

const VariablesFormEvents = UiSchema.TaggedEnum({
	Saved: {},
});

const VariablesFormNoDeps = Html.component({
	name: "VariablesForm",
	props: Schema.Struct({ serviceId: Schema.String }),
	model: Schema.Struct({
		edited: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: VariablesFormMessage,
	events: VariablesFormEvents,
	queries: {
		variables: {
			query: WatchVariables,
			args: ({ props }) => ({ serviceId: props.serviceId }),
		},
	},
}).make({
	init: () => ({ edited: null, error: null }),
	update: {
		UpdatedVariables: ($, { variables }) =>
			$.evolve({ edited: variables, error: null }),
		SubmittedVariables: ($, { variables }) =>
			$.evolve({ error: null }).run(
				SetVariables.make({
					serviceId: $.props.serviceId,
					variables,
				}).pipe(
					Command.match({
						onSuccess: () => VariablesFormMessage.SucceededSetVariables(),
						onFailure: (error) =>
							VariablesFormMessage.FailedSetVariables({
								reason:
									error._tag === "Unavailable" ? error.message : UNREACHABLE,
							}),
					}),
				),
			),
		SucceededSetVariables: ($) =>
			$.evolve({ edited: null }).emit(VariablesFormEvents.Saved()),
		FailedSetVariables: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { edited, error }) => {
		const saved = AsyncResult.isSuccess(h.queries.variables)
			? h.queries.variables.value
			: null;
		const variables = edited ?? saved ?? "";
		const hasFailedToLoad = AsyncResult.isFailure(h.queries.variables);

		return h.form
			.class("variables")
			.on("submit", VariablesFormMessage.SubmittedVariables({ variables }))
			.children(
				h.textarea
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
						VariablesFormMessage.UpdatedVariables({ variables: value }),
					),
				h.div.class("variables-save").children(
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
				),
			);
	},
});

export const VariablesForm = VariablesFormNoDeps.pipe(
	Component.provide([WatchVariables.layer, SetVariables.layer]),
);

import { Button } from "@foliumhq/ui/components/button";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { SetExtension } from "../commands/set-extension";
import { getQueryError } from "../get-query-error";
import { ListExtensions } from "../queries/list-extensions";

const ExtensionsMessage = UiSchema.TaggedEnum({
	UpdatedSearch: { search: Schema.String },
	ClickedExtension: { name: Schema.String, isInstalled: Schema.Boolean },
	SucceededSetExtension: {},
	FailedSetExtension: { reason: Schema.String },
});

const ExtensionsNoDeps = Html.component({
	name: "Extensions",
	props: Schema.Struct({ serviceId: Schema.String }),
	model: Schema.Struct({
		search: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	message: ExtensionsMessage,
	queries: {
		extensions: {
			query: ListExtensions,
			args: ({ props }) => ({ serviceId: props.serviceId }),
		},
	},
}).make({
	init: () => ({ search: "", error: null }),
	update: {
		UpdatedSearch: ($, { search }) => $.evolve({ search }),
		ClickedExtension: ($, { name, isInstalled }) =>
			$.evolve({ error: null }).run(
				SetExtension.make({
					serviceId: $.props.serviceId,
					name,
					isInstalled: !isInstalled,
				}).pipe(
					Command.match({
						onSuccess: () => ExtensionsMessage.SucceededSetExtension(),
						onFailure: (error) =>
							ExtensionsMessage.FailedSetExtension({
								reason: getQueryError(error),
							}),
					}),
				),
			),
		SucceededSetExtension: ($) => $.model,
		FailedSetExtension: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, { search, error }) => {
		const { extensions } = h.queries;
		const loadError = AsyncResult.builder(extensions)
			.onError(getQueryError)
			.orElse(() => null);
		const reason = error ?? loadError;
		const wanted = search.trim().toLowerCase();
		const found = AsyncResult.isSuccess(extensions)
			? extensions.value.filter(({ name, description }) =>
					`${name} ${description}`.toLowerCase().includes(wanted),
				)
			: [];

		return h.div.class("extensions").children(
			h.input
				.attrs({
					type: "search",
					"aria-label": "Find an extension",
					placeholder: "Find an extension",
					autocomplete: "off",
				})
				.value(search)
				.on("input", ({ value }) =>
					ExtensionsMessage.UpdatedSearch({ search: value }),
				),
			reason !== null &&
				h.p.class("form-error").attr("role", "alert").children(reason),
			h.ul.children(
				found.map(({ name, description, isInstalled }) =>
					h.li.key(name).children(
						h.code(name),
						h.span(description),
						Button(h, {
							variant: isInstalled ? "ghost" : "outline",
							size: "sm",
							disabled: h.isRunning(SetExtension),
							onPress: ExtensionsMessage.ClickedExtension({
								name,
								isInstalled,
							}),
						})
							.attr(
								"aria-label",
								`${isInstalled ? "Remove" : "Install"} ${name}`,
							)
							.children(isInstalled ? "Remove" : "Install"),
					),
				),
			),
		);
	},
});

export const Extensions = ExtensionsNoDeps.pipe(
	Component.provide([ListExtensions.layer, SetExtension.layer]),
);

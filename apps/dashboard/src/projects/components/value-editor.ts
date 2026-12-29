import type { Reference } from "@foliumhq/api/project";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Positioning } from "effect/ui/kit";
import { WatchReferences } from "../queries/watch-references";
import {
	findTypedReference,
	findVariableName,
	suggestReferences,
} from "./suggest-references";

const EditorRef = Html.ref("ValueEditor", "textarea");
const OptionRef = Html.ref("ValueEditor.option", "div");

const ValueEditorMessage = UiSchema.TaggedEnum({
	UpdatedText: { text: Schema.String, caret: Schema.Finite },
	MovedCaret: { caret: Schema.Finite },
	Scrolled: { top: Schema.Finite, left: Schema.Finite },
	FocusedEmpty: {},
	RequestedClose: {},
	HighlightedReference: { reference: Schema.String },
	PickedReference: { before: Schema.String, after: Schema.String },
	PlacedReferences: {},
});
type Message = typeof ValueEditorMessage.Type;

const ValueEditorEvents = UiSchema.TaggedEnum({
	Updated: { value: Schema.String },
});

const ValueEditorNoDeps = Html.component({
	name: "ValueEditor",
	props: Schema.Struct({
		serviceId: Schema.String,
		label: Schema.String,
		value: Schema.String,
		name: Schema.NullOr(Schema.String),
		placeholder: Schema.optional(Schema.String),
		isDisabled: Schema.Boolean,
	}),
	model: Schema.Struct({
		caret: Schema.Finite,
		isOpen: Schema.Boolean,
		highlighted: Schema.NullOr(Schema.String),
		scroll: Schema.Struct({ top: Schema.Finite, left: Schema.Finite }),
	}),
	message: ValueEditorMessage,
	events: ValueEditorEvents,
	queries: {
		references: {
			query: WatchReferences,
			args: ({ props }) => ({ serviceId: props.serviceId }),
		},
	},
}).make({
	init: () => ({
		caret: 0,
		isOpen: false,
		highlighted: null,
		scroll: { top: 0, left: 0 },
	}),
	update: {
		UpdatedText: ($, { text, caret }) =>
			$.evolve({ caret, isOpen: true, highlighted: null }).emit(
				ValueEditorEvents.Updated({ value: text }),
			),
		MovedCaret: ($, { caret }) =>
			caret === $.model.caret ? $.model : $.evolve({ caret, isOpen: false }),
		Scrolled: ($, scroll) => $.evolve({ scroll }),
		FocusedEmpty: ($) =>
			$.evolve({ caret: 0, isOpen: true, highlighted: null }),
		RequestedClose: ($) => $.evolve({ isOpen: false }),
		HighlightedReference: ($, { reference }) =>
			$.evolve({ highlighted: reference }).run(
				HtmlCommand.ScrollIntoView.make({
					ref: OptionRef.at(reference),
					options: { block: "nearest" },
				}).pipe(Command.asNoop),
			),
		PlacedReferences: ($) => $.model,
		PickedReference: ($, { before, after }) =>
			$.evolve({ caret: before.length, isOpen: false })
				.emit(ValueEditorEvents.Updated({ value: `${before}${after}` }))
				.run(
					HtmlCommand.Focus.make({ ref: EditorRef }).pipe(Command.asNoop),
					HtmlCommand.Select.make({
						ref: EditorRef,
						options: { start: before.length },
					}).pipe(Command.asNoop),
				),
	},
	view: (h, { caret, isOpen, highlighted, scroll }) => {
		const { label, value, name, placeholder, isDisabled } = h.props;
		const typed = isOpen
			? findTypedReference(value, caret, name !== null)
			: null;
		const suggestions =
			typed !== null && AsyncResult.isSuccess(h.queries.references)
				? suggestReferences(
						h.queries.references.value,
						typed.query,
						name ?? findVariableName(value, caret),
					)
				: [];
		const current =
			suggestions.find(({ reference }) => reference === highlighted) ??
			(typed?.isOpened ? suggestions[0] : undefined);
		const index = current === undefined ? -1 : suggestions.indexOf(current);

		const highlight = (next: Reference | undefined) =>
			next && ValueEditorMessage.HighlightedReference(next);
		const pick = (picked: Reference | undefined) =>
			picked === undefined || typed === null
				? undefined
				: ValueEditorMessage.PickedReference({
						before: `${value.slice(0, typed.start)}${picked.reference}`,
						after: value.slice(typed.end),
					});
		const keys: Partial<Record<string, () => Message | undefined>> = {
			ArrowDown: () => highlight(suggestions[index + 1] ?? suggestions[0]),
			ArrowUp: () => highlight(suggestions.at(index < 1 ? -1 : index - 1)),
			Enter: () => pick(current),
			Tab: () => pick(current),
			Escape: () => ValueEditorMessage.RequestedClose(),
		};
		const isShown = suggestions.length > 0;
		const caretId = h.id("caret");
		const listId = h.id("references");
		const popup = h.div
			.class("references")
			.popover("manual", isShown)
			.attr("style", Positioning.positionerStyle("absolute"))
			.on("mousedown", () => undefined, { preventDefault: "always" });

		return h.div.class("value-editor").children(
			h.textarea
				.ref(EditorRef)
				.attrs({
					"aria-label": label,
					"aria-autocomplete": "list",
					"aria-haspopup": "listbox",
					"aria-controls": isShown ? listId : undefined,
					"aria-activedescendant":
						current === undefined
							? undefined
							: h.id("reference", current.reference),
					placeholder,
					autocomplete: "off",
					autocapitalize: "off",
					spellcheck: "false",
				})
				.disabled(isDisabled)
				.value(value)
				.on("input", ({ value: text, selectionStart }) =>
					ValueEditorMessage.UpdatedText({
						text,
						caret: selectionStart ?? text.length,
					}),
				)
				.on("selectionchange", ({ selectionStart }) =>
					ValueEditorMessage.MovedCaret({ caret: selectionStart ?? 0 }),
				)
				.on("scroll", (scroll) => ValueEditorMessage.Scrolled(scroll))
				.on("focus", () =>
					name !== null && value === ""
						? ValueEditorMessage.FocusedEmpty()
						: undefined,
				)
				.on("blur", ValueEditorMessage.RequestedClose())
				.on(
					"keydown",
					({ key, shift, composing }) =>
						isShown && !shift && !composing ? keys[key]?.() : undefined,
					{ preventDefault: true },
				),
			typed !== null &&
				h.div
					.class("value-caret")
					.attr("aria-hidden", "true")
					.children(
						h.div
							.style({
								transform: `translate(${-scroll.left}px, ${-scroll.top}px)`,
							})
							.children(value.slice(0, typed.start), h.span.id(caretId)),
					),
			(isShown
				? popup.onMount(
						Positioning.TrackPosition(
							Positioning.trackArgs(
								{ align: "start", sideOffset: 6, collisionPadding: 8 },
								{ side: "bottom", anchorSelector: `[id="${caretId}"]` },
							),
						).pipe(Mount.map(() => ValueEditorMessage.PlacedReferences())),
					)
				: popup
			).children(
				h.div
					.id(listId)
					.class("references-list")
					.attrs({ role: "listbox", "aria-label": "Values you can use" })
					.children(
						suggestions.map((suggestion) =>
							h.div
								.key(suggestion.reference)
								.id(h.id("reference", suggestion.reference))
								.ref(OptionRef.at(suggestion.reference))
								.attrs({
									role: "option",
									"aria-selected": `${suggestion === current}`,
								})
								.on("click", () => pick(suggestion))
								.children(h.span(suggestion.service), suggestion.variable),
						),
					),
			),
		);
	},
});

export const ValueEditor = ValueEditorNoDeps.pipe(
	Component.provide([WatchReferences.layer]),
);

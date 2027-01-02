import {
	defaultKeymap,
	history,
	historyKeymap,
	indentWithTab,
} from "@codemirror/commands";
import {
	bracketMatching,
	HighlightStyle,
	syntaxHighlighting,
} from "@codemirror/language";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const colors = HighlightStyle.define([
	{ tag: tags.keyword, color: "#93b4d6" },
	{
		tag: [tags.string, tags.special(tags.string), tags.content],
		color: "#a9c9a4",
	},
	{ tag: [tags.number, tags.bool, tags.null], color: "#c3a9d9" },
	{ tag: tags.typeName, color: "var(--warning)" },
	{
		tag: [
			tags.propertyName,
			tags.attributeName,
			tags.tagName,
			tags.heading,
			tags.definition(tags.variableName),
		],
		color: "#93b4d6",
	},
	{ tag: [tags.comment, tags.meta, tags.angleBracket], color: "#8d8d89" },
]);

const theme = EditorView.theme(
	{
		"&": { height: "100%" },
		"&.cm-focused": { outline: "none" },
		".cm-scroller": {
			padding: "8px 8px 56px",
			fontFamily: "var(--font-mono)",
			fontSize: "13px",
			lineHeight: "1.75",
			letterSpacing: "0",
		},
		"@media (pointer: coarse)": { ".cm-scroller": { fontSize: "16px" } },
		".cm-cursor": { borderLeftColor: "var(--foreground)" },
		"&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
			{ background: "#93b4d638" },
		".cm-line": { paddingInline: "14px" },
		".cm-gutters": {
			border: "0",
			color: "#62625f",
			background: "var(--surface)",
		},
		".cm-tooltip": {
			overflow: "hidden",
			border: "1px solid var(--input)",
			borderRadius: "10px",
			background: "var(--card)",
			boxShadow: "0 18px 44px #0009",
		},
		".cm-tooltip.cm-tooltip-autocomplete > ul": {
			padding: "6px",
			fontFamily: "var(--font-mono)",
			fontSize: "13px",
		},
		".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
			padding: "5px 10px",
			borderRadius: "7px",
		},
		".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
			color: "var(--foreground)",
			background: "var(--accent)",
		},
		".cm-completionMatchedText": { fontWeight: "600", textDecoration: "none" },
		".cm-completionDetail": { color: "var(--muted-foreground)" },
	},
	{ dark: true },
);

export const editorBase = [
	keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
	history(),
	drawSelection(),
	bracketMatching(),
	syntaxHighlighting(colors),
	theme,
];

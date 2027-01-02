import {
	autocompletion,
	closeBrackets,
	closeBracketsKeymap,
	completionKeymap,
} from "@codemirror/autocomplete";
import {
	defaultKeymap,
	history,
	historyKeymap,
	indentWithTab,
} from "@codemirror/commands";
import { PostgreSQL, sql } from "@codemirror/lang-sql";
import {
	bracketMatching,
	HighlightStyle,
	syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, keymap } from "@codemirror/view";
import type { DatabaseTable } from "@foliumhq/api/database";
import type { DatabaseEngine } from "@foliumhq/api/project";
import { tags } from "@lezer/highlight";

const colors = HighlightStyle.define([
	{ tag: tags.keyword, color: "#93b4d6" },
	{ tag: [tags.string, tags.special(tags.string)], color: "#a9c9a4" },
	{ tag: [tags.number, tags.bool, tags.null], color: "#c3a9d9" },
	{ tag: tags.typeName, color: "var(--warning)" },
	{ tag: tags.comment, color: "#8d8d89" },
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

const getLanguage = (
	engine: DatabaseEngine,
	tables: ReadonlyArray<DatabaseTable>,
) =>
	engine === "postgres"
		? sql({
				dialect: PostgreSQL,
				schema: Object.fromEntries(
					tables.map(({ name, columns }) => [name, columns]),
				),
			})
		: [];

export type EditorOptions = {
	text: string;
	label: string;
	engine: DatabaseEngine;
	tables: ReadonlyArray<DatabaseTable>;
	onChange: (text: string) => void;
	onSelect: (text: string) => void;
	onRun: (text: string) => void;
};

const getSelected = ({ doc, selection: { main } }: EditorState) =>
	doc.sliceString(main.from, main.to);

export const createEditor = (
	parent: HTMLElement,
	{ text, label, engine, tables, onChange, onSelect, onRun }: EditorOptions,
) => {
	const language = new Compartment();
	const run = ({ state }: EditorView) => {
		const selected = getSelected(state);
		onRun(selected.trim() === "" ? state.doc.toString() : selected);
		return true;
	};
	const view = new EditorView({
		parent,
		state: EditorState.create({
			doc: text,
			selection: { anchor: text.length },
			extensions: [
				Prec.highest(keymap.of([{ key: "Mod-Enter", run }])),
				keymap.of([
					...closeBracketsKeymap,
					...completionKeymap,
					...historyKeymap,
					...defaultKeymap,
					indentWithTab,
				]),
				history(),
				drawSelection(),
				autocompletion({ icons: false }),
				closeBrackets(),
				bracketMatching(),
				syntaxHighlighting(colors),
				theme,
				EditorView.lineWrapping,
				EditorView.contentAttributes.of({ "aria-label": label }),
				EditorView.updateListener.of(({ docChanged, selectionSet, state }) => {
					if (docChanged) onChange(state.doc.toString());
					if (docChanged || selectionSet) onSelect(getSelected(state));
				}),
				language.of(getLanguage(engine, tables)),
			],
		}),
	});

	return {
		setText: (next: string) => {
			const { doc } = view.state;
			if (doc.toString() === next) return;
			view.dispatch({ changes: { from: 0, to: doc.length, insert: next } });
		},
		setTables: (next: ReadonlyArray<DatabaseTable>) =>
			view.dispatch({
				effects: language.reconfigure(getLanguage(engine, next)),
			}),
		destroy: () => view.destroy(),
	};
};

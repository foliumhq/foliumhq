import {
	autocompletion,
	closeBrackets,
	closeBracketsKeymap,
	completionKeymap,
} from "@codemirror/autocomplete";
import { PostgreSQL, sql } from "@codemirror/lang-sql";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { DatabaseTable } from "@foliumhq/api/database";
import type { DatabaseEngine } from "@foliumhq/api/project";
import { editorBase } from "#components/editor-base";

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
				keymap.of([...closeBracketsKeymap, ...completionKeymap]),
				autocompletion({ icons: false }),
				closeBrackets(),
				editorBase,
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

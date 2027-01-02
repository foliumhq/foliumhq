import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { editorBase } from "#components/editor-base";
import { getLanguage } from "./get-language";

export type FileEditorOptions = {
	label: string;
	path: string;
	text: string;
	hasLineNumbers: boolean;
	onChange: (text: string) => void;
};

export const createFileEditor = (
	parent: HTMLElement,
	{ label, path, text, hasLineNumbers, onChange }: FileEditorOptions,
) => {
	const language = new Compartment();
	const numbers = new Compartment();
	const getNumbers = (isShown: boolean) => (isShown ? lineNumbers() : []);
	let saved = text;
	const view = new EditorView({
		parent,
		state: EditorState.create({
			doc: text,
			extensions: [
				editorBase,
				text.includes("\r\n") ? EditorState.lineSeparator.of("\r\n") : [],
				EditorView.contentAttributes.of({ "aria-label": label }),
				EditorView.updateListener.of(({ docChanged, state }) => {
					if (docChanged) onChange(state.sliceDoc());
				}),
				language.of(getLanguage(path)),
				numbers.of(getNumbers(hasLineNumbers)),
			],
		}),
	});

	return {
		setSaved: (next: string) => {
			const isUnchanged = view.state.sliceDoc() === saved;
			saved = next;
			if (!isUnchanged || view.state.sliceDoc() === next) return;
			view.dispatch({
				changes: { from: 0, to: view.state.doc.length, insert: next },
			});
		},
		setPath: (next: string) =>
			view.dispatch({ effects: language.reconfigure(getLanguage(next)) }),
		setLineNumbers: (isShown: boolean) =>
			view.dispatch({ effects: numbers.reconfigure(getNumbers(isShown)) }),
		destroy: () => view.destroy(),
	};
};

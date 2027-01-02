import type { Html } from "effect/ui/html";
import { highlightCode } from "./highlight-code";

export type CodeEditorProps<M> = {
	path: string;
	text: string;
	hasLineNumbers: boolean;
	onInput: (text: string) => M;
};

export function CodeEditor<M>(
	h: Html.H<M>,
	{ path, text, hasLineNumbers, onInput }: CodeEditorProps<M>,
) {
	return h.div.class("code-editor").children(
		hasLineNumbers &&
			h.pre
				.class("code-lines")
				.attr("aria-hidden", "true")
				.children(
					text
						.split("\n")
						.map((_, index) => index + 1)
						.join("\n"),
				),
		h.pre.attr("aria-hidden", "true").children(
			highlightCode(path, text).map(({ text, color }) =>
				color === null ? text : h.span.class(`log-${color}`).children(text),
			),
			"\n",
		),
		h.textarea
			.attrs({
				"aria-label": path === "" ? "New file" : path,
				autocomplete: "off",
				autocapitalize: "off",
				spellcheck: "false",
			})
			.value(text)
			.on("input", ({ value }) => onInput(value)),
	);
}

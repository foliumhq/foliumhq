import { Unavailable } from "@foliumhq/api/unavailable";
import { Effect } from "effect";
import { parseVariables } from "./parse-variables";

const ASSIGNMENT =
	/^[ \t]*(?:export[ \t]+)?([^\s=#]+)[ \t]*=[ \t]*(?:(['"`])[^]*?\2)?.*(?:\n|$)/gm;

const quotes = ["'", "`", '"'];

const toLine = (name: string, value: string) => {
	if (/^[\w./:@%+,?&=~${}-]*$/.test(value)) return `${name}=${value}\n`;
	const quote = quotes.find((mark) => !value.includes(mark)) ?? '"';
	return `${name}=${quote}${value}${quote}\n`;
};

const removeVariable = (text: string, name: string) =>
	text.replace(ASSIGNMENT, (line, found) => (found === name ? "" : line));

const setVariable = (text: string, name: string, value: string) => {
	if (parseVariables(text)[name] === value) return text;
	const line = toLine(name, value);
	const replaced = text.replace(ASSIGNMENT, (old, found) =>
		found === name ? line : old,
	);
	if (replaced !== text) return replaced;
	const separator = text === "" || text.endsWith("\n") ? "" : "\n";
	return `${text}${separator}${line}`;
};

export const editVariables = Effect.fnUntraced(function* (
	text: string,
	set: Readonly<Record<string, string>>,
	remove: ReadonlyArray<string>,
) {
	const kept = remove.reduce(removeVariable, text);
	const edited = Object.entries(set).reduce(
		(current, [name, value]) => setVariable(current, name, value),
		kept,
	);
	const expected = { ...parseVariables(text), ...set };
	const saved = parseVariables(edited);
	const bad = Object.keys({ ...expected, ...saved }).find((name) =>
		remove.includes(name) && !Object.hasOwn(set, name)
			? Object.hasOwn(saved, name)
			: saved[name] !== expected[name],
	);
	if (bad !== undefined) {
		return yield* new Unavailable({
			message: `Couldn’t save ${bad} safely. Edit it in the raw editor on the canvas`,
		});
	}
	return edited;
});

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

export const editVariables = Effect.fnUntraced(function* (
	text: string,
	set: Readonly<Record<string, string>>,
	remove: ReadonlyArray<string>,
) {
	const removed = new Set(remove);
	const kept = text.replace(ASSIGNMENT, (line, name: string) =>
		removed.has(name) ? "" : line,
	);
	const current = parseVariables(kept);
	const lines = new Map(
		Object.entries(set)
			.filter(([name, value]) => current[name] !== value)
			.map(([name, value]) => [name, toLine(name, value)]),
	);
	const found = new Set<string>();
	const replaced = kept.replace(ASSIGNMENT, (line, name: string) => {
		const next = lines.get(name);
		if (next === undefined) return line;
		found.add(name);
		return next;
	});
	const added = [...lines].flatMap(([name, line]) =>
		found.has(name) ? [] : [line],
	);
	const separator = replaced === "" || replaced.endsWith("\n") ? "" : "\n";
	const edited =
		added.length === 0 ? replaced : `${replaced}${separator}${added.join("")}`;

	const expected = { ...parseVariables(text), ...set };
	const saved = parseVariables(edited);
	const bad = Object.keys({ ...expected, ...saved }).find((name) =>
		removed.has(name) && !Object.hasOwn(set, name)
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

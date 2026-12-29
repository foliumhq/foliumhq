import type { Variable } from "@foliumhq/api/project";

const ASSIGNMENT =
	/^[ \t]*(?:export[ \t]+)?([^\s=#]+)[ \t]*=[ \t]*(?:(['"`])([^]*?)\2|([^#\n]*))/gm;

const quotes = ['"', "'", "`"];

const toLine = ({ name, value }: Variable) => {
	if (/^[\w./:@%+,?&=~-]*$/.test(value)) return `${name}=${value}`;
	const quote = quotes.find((mark) => !value.includes(mark)) ?? '"';
	return `${name}=${quote}${value}${quote}`;
};

export const parseDemoVariables = (text: string): ReadonlyArray<Variable> =>
	Array.from(
		new Map(
			Array.from(
				text.matchAll(ASSIGNMENT),
				([, name = "", , quoted, bare = ""]) =>
					[name, quoted ?? bare.trim()] as const,
			),
		),
		([name, value]) => ({ name, value }),
	);

export const editDemoVariables = (
	text: string,
	set: Readonly<Record<string, string>>,
	remove: ReadonlyArray<string>,
) => {
	const kept = parseDemoVariables(text).filter(
		({ name }) => !remove.includes(name),
	);
	const added = Object.entries(set)
		.filter(([name]) => kept.every((variable) => variable.name !== name))
		.map(([name, value]) => ({ name, value }));
	return [
		...kept.map(({ name, value }) => ({ name, value: set[name] ?? value })),
		...added,
	]
		.map(toLine)
		.join("\n");
};

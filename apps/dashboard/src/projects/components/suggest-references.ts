import type { Reference } from "@foliumhq/api/project";

export type TypedReference = {
	start: number;
	query: string;
	isOpened: boolean;
};

export function findTypedReference(
	text: string,
	caret: number,
	isWholeValue: boolean,
): TypedReference | null {
	const before = text.slice(0, caret);
	const opened = /\$\{\{([^{}\n]*)$/.exec(before);
	if (opened !== null) {
		const [, query = ""] = opened;
		return { start: opened.index, query, isOpened: true };
	}
	const plain =
		/\$\{?([\w.-]*)$/.exec(before) ??
		(isWholeValue ? /^([\w.-]*)$/.exec(text) : null);
	if (plain === null) return null;
	const [, query = ""] = plain;
	return { start: plain.index, query, isOpened: false };
}

export function findVariableName(text: string, caret: number) {
	const line = text.slice(0, caret).split("\n").at(-1) ?? "";
	return /^(?:export\s+)?([^\s=#]+)=/.exec(line)?.[1] ?? "";
}

const getWords = (text: string) => text.toLowerCase().split(/[\s._-]+/);

export function suggestReferences(
	references: ReadonlyArray<Reference>,
	query: string,
	name: string,
) {
	const parts = query.toLowerCase().split(/[\s.]+/);
	const nameWords = getWords(name);
	const getRank = ({ service, variable }: Reference) => {
		const words = getWords(`${service}.${variable}`);
		const shared = nameWords.filter((word) => words.includes(word)).length;
		return (
			shared * 2 + Number(service.toLowerCase().startsWith(parts[0] ?? ""))
		);
	};
	return references
		.filter(({ service, variable }) => {
			const text = `${service}.${variable}`.toLowerCase();
			return parts.every((part) => text.includes(part));
		})
		.toSorted((a, b) => getRank(b) - getRank(a));
}

export function insertReference(
	text: string,
	caret: number,
	{ start, isOpened }: TypedReference,
	reference: string,
) {
	const rest = text.slice(caret);
	return {
		before: `${text.slice(0, start)}${reference}`,
		after: isOpened ? rest.replace(/^[^{}\n]*\}\}/, "") : rest,
	};
}

import type { Reference } from "@foliumhq/api/project";

export type TypedReference = {
	start: number;
	end: number;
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
		const [closing = ""] = /^[^{}\n]*\}\}/.exec(text.slice(caret)) ?? [];
		const end = caret + closing.length;
		return { start: opened.index, end, query, isOpened: true };
	}
	const started = /\$\{?([\w.-]*)$/.exec(before);
	if (started !== null) {
		const [, query = ""] = started;
		return { start: started.index, end: caret, query, isOpened: false };
	}
	return isWholeValue && /^[\w.-]*$/.test(text)
		? { start: 0, end: text.length, query: text, isOpened: false }
		: null;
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

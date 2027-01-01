import { isAbove, isInside } from "./folders";
import type { Mention, Scan } from "./scan-text";

export const MAX_SUGGESTIONS = 50;

export const chooseSuggestions = (
	scans: ReadonlyArray<Scan>,
	directory: string,
): ReadonlyArray<Mention> => {
	const prefixes = scans.flatMap(({ prefixes }) => prefixes);
	const reads = scans.flatMap(({ reads, written }) => [
		...reads,
		...written.filter(({ name }) =>
			prefixes.some((prefix) => name.startsWith(prefix.name)),
		),
	]);
	const examples = scans.flatMap(({ examples }) => examples);
	const ourExamples = examples.filter(({ path }) => isAbove(path, directory));

	const chosen = new Map<string, Mention>();
	for (const { name, path, line } of [
		...ourExamples.filter(({ isOptional }) => !isOptional),
		...reads.filter(({ path }) => isInside(path, directory)),
		...ourExamples,
		...reads,
	]) {
		if (!chosen.has(name)) chosen.set(name, { name, path, line });
	}
	return [...chosen.values()].slice(0, MAX_SUGGESTIONS);
};

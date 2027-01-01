import { MAX_SUGGESTIONS } from "./choose-suggestions";
import type { Picked } from "./pick-required";
import type { Mention, Scan } from "./scan-text";

export type Answer = typeof Picked.Type & { readonly question: string };

export type Required = Mention & { readonly secretLength: number | null };

const clampLength = (length: number | null) =>
	length === null ? null : Math.min(Math.max(Math.round(length), 16), 128);

export const applyAnswer = (
	scans: ReadonlyArray<Scan>,
	suggestions: ReadonlyArray<Mention>,
	answer: Answer | null,
) => {
	if (answer === null) return { found: suggestions, required: [] };
	const places = new Map(
		[
			...scans.flatMap(({ written }) => written),
			...scans.flatMap(({ reads }) => reads),
			...scans.flatMap(({ examples }) => examples),
			...suggestions,
		].map(({ name, path, line }) => [name, { name, path, line }]),
	);
	const required = new Map(
		answer.required.flatMap(({ name, secretLength }) => {
			const place = places.get(name);
			if (place === undefined) return [];
			return [[name, { ...place, secretLength: clampLength(secretLength) }]];
		}),
	);
	const others = answer.others.flatMap((name) => places.get(name) ?? []);
	const found = new Map(
		[...others, ...suggestions]
			.filter(({ name }) => !required.has(name))
			.map((mention) => [mention.name, mention]),
	);
	return {
		found: [...found.values()].slice(0, MAX_SUGGESTIONS),
		required: [...required.values()],
	};
};

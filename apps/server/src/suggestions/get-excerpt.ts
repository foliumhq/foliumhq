import { isAbove, isInside } from "./folders";
import type { Scan } from "./scan-text";

export type Excerpt = {
	readonly path: string;
	readonly text: string;
	readonly rank: number;
};

const MAX_LENGTH = 12_000;
const MAX_TOTAL_LENGTH = 32_000;

const CONFIG_FILE =
	/(^|[/._-])(\w*config|settings|options|env)([._-][^/]*|\/[^/]+)?$/i;
const SETUP_FILE =
	/(^|\/)(README\.md|Dockerfile|(docker-)?compose(\.prod\w*)?\.ya?ml)$/i;
const ENV_FILE = /(^|\/)(\.env[^/]*|[^/]*\.env)$/i;
const EXAMPLE_FILE = /(example|sample|template|dist)[^/]*$/i;
const ENV_NAME = /^\s*(?:export )?([A-Z][A-Z0-9_]*)\s*=/;
const SECRET = /(?<![\w/+-])(?=[\w/+-]*\d)(?=[\w/+-]*[a-z])[\w/+-]{24,}={0,2}/g;
const URL_PASSWORD = /:\/\/[^\s/:@]*:[^\s/@]+@/g;

const hideSecrets = (path: string, lines: ReadonlyArray<string>) => {
	if (ENV_FILE.test(path) && !EXAMPLE_FILE.test(path)) {
		return lines
			.flatMap((line) => ENV_NAME.exec(line)?.[1] ?? [])
			.map((name) => `${name}=`);
	}
	return lines.map((line) =>
		line.replace(URL_PASSWORD, "://[hidden]@").replace(SECRET, "[hidden]"),
	);
};

const keepNear = (
	lines: ReadonlyArray<string>,
	wanted: ReadonlyArray<{ readonly line: number }>,
) => {
	const near = new Set(
		wanted.flatMap(({ line }) => [-3, -2, -1, 0, 1].map((step) => line + step)),
	);
	return lines.map((line, index) => (near.has(index) ? line : ""));
};

const getRank = (
	path: string,
	{ isCode, examples, reads, prefixes, written }: Scan,
	directory: string,
) => {
	const isNear = isAbove(path, directory) || isInside(path, directory);
	if (examples.length > 0) return isAbove(path, directory) ? 0 : undefined;
	if (SETUP_FILE.test(path)) return isAbove(path, directory) ? 2 : undefined;
	if (!isCode) return undefined;
	const isConfig = CONFIG_FILE.test(path) && written.length >= 8;
	if (prefixes.length > 0 || isConfig) return isNear ? 1 : 3;
	if (reads.length === 0) return undefined;
	return isNear ? 4 : 5;
};

export const getExcerpt = (
	path: string,
	text: string,
	scan: Scan,
	directory: string,
): Excerpt | undefined => {
	const rank = getRank(path, scan, directory);
	if (rank === undefined) return undefined;
	const lines = text.split("\n").map((line) => line.slice(0, 300));
	const { reads, written, prefixes } = scan;
	const isWhole = rank === 0 || (rank === 1 && text.length <= MAX_LENGTH);
	const kept = isWhole
		? lines
		: keepNear(lines, rank < 4 ? [...reads, ...written, ...prefixes] : reads);
	const safe = hideSecrets(path, kept)
		.join("\n")
		.replace(/\n{3,}/g, "\n…\n");
	return { path, rank, text: safe.slice(0, MAX_LENGTH) };
};

export const joinExcerpts = (excerpts: ReadonlyArray<Excerpt>) => {
	const ranked = excerpts.toSorted(
		(a, b) => a.rank - b.rank || (a.path < b.path ? -1 : 1),
	);
	let joined = "";
	for (const { path, text } of ranked) {
		const file = `<file path="${path}">\n${text}\n</file>\n\n`;
		if (joined.length + file.length <= MAX_TOTAL_LENGTH) joined += file;
	}
	return joined;
};

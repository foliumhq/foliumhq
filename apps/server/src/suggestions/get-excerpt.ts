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
const REAL_ENV_FILE = /(^|\/)\.env(\.(?!example|sample|template|dist)\w+)?$/i;
const SECRET = /(?<![\w/+-])(?=[\w/+-]*\d)(?=[\w/+-]*[a-z])[\w/+-]{24,}={0,2}/g;
const URL_PASSWORD = /:\/\/[^\s/:@]*:[^\s/@]+@/g;

const hideSecrets = (path: string, text: string) =>
	REAL_ENV_FILE.test(path)
		? text.replace(/=.*$/gm, "=")
		: text.replace(URL_PASSWORD, "://[hidden]@").replace(SECRET, "[hidden]");

const keepNear = (
	lines: ReadonlyArray<string>,
	wanted: ReadonlyArray<{ readonly line: number }>,
) => {
	const near = new Set(
		wanted.flatMap(({ line }) => [-3, -2, -1, 0, 1].map((step) => line + step)),
	);
	return lines
		.map((line, index) => (near.has(index) ? line : ""))
		.join("\n")
		.replace(/\n{3,}/g, "\n…\n");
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
	const isWhole = rank < 2 && text.length <= MAX_LENGTH;
	const kept =
		isWhole || rank === 0
			? lines.join("\n")
			: keepNear(lines, rank < 4 ? [...reads, ...written, ...prefixes] : reads);
	return { path, rank, text: hideSecrets(path, kept).slice(0, MAX_LENGTH) };
};

export const joinExcerpts = (excerpts: ReadonlyArray<Excerpt>) => {
	let length = 0;
	return excerpts
		.toSorted((a, b) => a.rank - b.rank || (a.path < b.path ? -1 : 1))
		.map(({ path, text }) => `<file path="${path}">\n${text}\n</file>`)
		.filter((file) => {
			length += file.length;
			return length <= MAX_TOTAL_LENGTH;
		})
		.join("\n\n");
};

import { existsSync, readFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { $ } from "bun";
import { parseSync } from "oxc-parser";

type FindComments = (text: string) => number[];

function findInScript(filename: string): FindComments {
	return (text) => {
		if (!/\/[/*]/.test(text)) return [];
		return parseSync(filename, text)
			.comments.map((comment) => comment.start)
			.filter((index) => !text.startsWith("#!", index));
	};
}

function findByPattern(pattern: RegExp): FindComments {
	return (text) =>
		[...text.matchAll(pattern)]
			.filter((match) => match.groups?.comment !== undefined)
			.map((match) => match.index);
}

const findInTs = findInScript("source.ts");
const findInJsx = findInScript("source.tsx");
const findInJs = findInScript("source.jsx");
const findInJson: FindComments = (text) =>
	findInJs(`(${text}\n)`).map((index) => index - 1);
const findInCss = findByPattern(
	/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\)|(?<comment>\/\*[\s\S]*?\*\/)/g,
);
const findInMarkup = findByPattern(/(?<comment><!--(?!app-html-->))/g);
const findInHash = findByPattern(
	/"(?:\\.|[^"\\\n])*"|'[^'\n]*'|(?<comment>(?<!\S)#(?!!).*)/g,
);

const finders: Record<string, FindComments> = {
	".ts": findInTs,
	".mts": findInTs,
	".cts": findInTs,
	".tsx": findInJsx,
	".js": findInJs,
	".mjs": findInJs,
	".cjs": findInJs,
	".jsx": findInJs,
	".json": findInJson,
	".jsonc": findInJson,
	".css": findInCss,
	".html": findInMarkup,
	".svg": findInMarkup,
	".yml": findInHash,
	".yaml": findInHash,
	".toml": findInHash,
	".sh": findInHash,
	".gitignore": findInHash,
};

const allowedMarkdown = new Set([
	"CLAUDE.md",
	"README.md",
	"packages/ui/README.md",
]);

const listing =
	await $`git ls-files -z --cached --others --exclude-standard`.text();
const paths = listing
	.split("\0")
	.filter(
		(path) =>
			path && path !== ".github/workflows/pullfrog.yml" && existsSync(path),
	);

const markdown = paths.filter(
	(path) => /\.(md|mdx|markdown)$/i.test(path) && !allowedMarkdown.has(path),
);

const comments: string[] = [];
for (const path of paths) {
	const findComments = finders[extname(path)] ?? finders[basename(path)];
	if (!findComments) continue;

	const text = readFileSync(path, "utf8");
	for (const index of findComments(text)) {
		comments.push(`${path}:${text.slice(0, index).split("\n").length}`);
	}
}

if (comments.length > 0) {
	console.error(
		`Comments are banned. Use a name, a type or a test instead.\n${comments.join("\n")}`,
	);
	process.exitCode = 1;
}

if (markdown.length > 0) {
	console.error(
		`New Markdown files are banned. Delete them, or put what matters in the README or the commit message.\n${markdown.join("\n")}`,
	);
	process.exitCode = 1;
}

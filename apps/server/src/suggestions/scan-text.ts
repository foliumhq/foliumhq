import { Schema } from "effect";

export const Mention = Schema.Struct({
	name: Schema.String,
	path: Schema.String,
	line: Schema.Int,
});
export type Mention = typeof Mention.Type;

export type Scan = {
	readonly isCode: boolean;
	readonly examples: ReadonlyArray<Mention & { readonly isOptional: boolean }>;
	readonly reads: ReadonlyArray<Mention>;
	readonly written: ReadonlyArray<Mention>;
	readonly prefixes: ReadonlyArray<Mention>;
};

const MAX_WRITTEN = 500;

const IGNORED_FOLDER =
	/(^|\/)(\.\w[\w-]*|node_modules|vendor|third_party|dist|locales?|i18n)\//i;
const IGNORED_FILE =
	/\.(lock|svg|map|snap|sum|po|csv|css|scss|min\.js)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|CHANGELOG\.\w+)$/i;
const SIDE_FOLDER =
	/(^|\/)(tests?|__\w+__|specs?|e2e|playwright|cypress|fixtures?|testdata|test-?utils|\w*tests|examples?\w*|scripts?|tools|bench\w*|docs?)\//i;
const SIDE_FILE =
	/[._-](test|spec|stories)\.\w+$|(playwright|cypress|vitest|jest)[\w.]*\.config\.\w+$|(^|\/)(test_\w+|conftest)\.py$|\.(mdx?|rst|adoc|txt|html?)$/i;
const EXAMPLE_FILE =
	/(^|\/)[\w.-]*env[\w-]*\.(example|sample|template|dist)[\w.-]*$|(^|\/)[\w-]*\.?(example|sample|template)\.env$|(^|\/)\.env(\.\w+)?$/i;

const EXAMPLE = /^\s{0,8}(#\s{0,3})?(?:export )?([A-Z][A-Z0-9_]+)=/;
const NAME = /(?<!\w)[A-Z][A-Z0-9_]+(?!\w)/g;
const CALL =
	/(?:env[\w.:!?<>]{0,40}\s?[([][^"'`()]{0,30}|\bconfig(?:\.[A-Z]\w{0,30})?\()["'`]$/i;
const TAG = /\benv(?:config)?["']?\s?[:=]\s?["']$/i;
const TAKEN_APART = /\}\s?=\s?(?:process|import\.meta|Bun)\.env\b/;
const SCHEMA_FIELD = /^\??\s?:\s?(?:z|v|t|Type|Schema|Joi|yup)\b/;
const PREFIX_SETTING =
	/env_?(?:var_?)?prefix\w{0,10}["']?\W{1,4}["']([A-Za-z]\w*)["']/i;
const READS_ENV = /getenv|lookupenv|environ|process\.env|env::var|env_prefix/i;
const PLATFORM_NAME =
	/^(CI|DEV|PROD|SSR|MODE|PORT|HOST|HOSTNAME|PATH|HOME|USER|SHELL|PWD|TZ|LANG|TMPDIR|TEMP|DEBUG|NO_COLOR|FORCE_COLOR|(HTTPS?|NO|ALL)_PROXY|LOCALAPPDATA|APPDATA|PROGRAMFILES|(NODE|RAILS|RACK|MIX)_ENV|NODE_(OPTIONS|EXTRA_CA_CERTS|TLS_REJECT_UNAUTHORIZED)|GO(PATH|ROOT|OS|ARCH)|JAVA_HOME|NEXT_(RUNTIME|PHASE)|NOTIFY_SOCKET|LISTEN_PID|GITHUB_(RUN_\w+|ACTIONS?|REF\w*|SHA|WORKSPACE)|VITEST|(XDG|CARGO|BUNDLER?|WATCHDOG|VERCEL|NETLIFY|HEROKU|RAILWAY|RENDER|FLY|TEST|E2E|PLAYWRIGHT|CYPRESS)(_\w+)?|\w+_(TESTS?|TESTING|TEST_\w+))$/;

export const isWorthReading = (path: string) =>
	EXAMPLE_FILE.test(path) ||
	(!IGNORED_FOLDER.test(path) && !IGNORED_FILE.test(path));

const isRead = (before: string, after: string) => {
	if (before.endsWith("env.")) return true;
	if (!/env|config/i.test(before)) return false;
	return (
		(/^["'`]/.test(after) && CALL.test(before)) ||
		(/^["',]/.test(after) && TAG.test(before))
	);
};

const isSideFile = (path: string, directory: string) => {
	const ownPath = path.startsWith(`${directory}/`)
		? path.slice(directory.length + 1)
		: path;
	return SIDE_FOLDER.test(ownPath) || SIDE_FILE.test(path);
};

const isPlatform = ({ name }: Mention) => PLATFORM_NAME.test(name);

const scanExample = (path: string, lines: ReadonlyArray<string>): Scan => ({
	isCode: false,
	examples: lines
		.flatMap((content, index) => {
			const [, comment, name] = EXAMPLE.exec(content) ?? [];
			if (name === undefined) return [];
			return { name, path, line: index + 1, isOptional: comment !== undefined };
		})
		.filter((mention) => !isPlatform(mention)),
	reads: [],
	written: [],
	prefixes: [],
});

export const scanText = (
	path: string,
	text: string,
	directory: string,
): Scan => {
	const lines = text
		.split("\n")
		.map((content) => (content.length > 1_000 ? "" : content));
	if (EXAMPLE_FILE.test(path)) return scanExample(path, lines);

	const isCode = !isSideFile(path, directory);
	const readsEnv = isCode && READS_ENV.test(text);
	const hasSettings = isCode && text.includes("BaseSettings");
	const reads: Array<Mention> = [];
	const written = new Map<string, Mention>();
	const prefixes: Array<Mention> = [];

	let opened: Array<Mention> = [];
	for (const [index, content] of lines.entries()) {
		const [, setting] =
			isCode && /prefix/i.test(content)
				? (PREFIX_SETTING.exec(content) ?? [])
				: [];
		if (setting !== undefined) {
			const name = `${setting.toUpperCase().replace(/_+$/, "")}_`;
			prefixes.push({ name, path, line: index + 1 });
		}
		if (content.includes("{")) opened = [];
		for (const { 0: name, index: start } of content.matchAll(NAME)) {
			const before = content.slice(Math.max(0, start - 80), start);
			const after = content.slice(
				start + name.length,
				start + name.length + 12,
			);
			const mention = { name, path, line: index + 1 };
			if (name.endsWith("_")) {
				const isLiteral = /["'`]$/.test(before) && /^(["'`]|\$\{)/.test(after);
				if (readsEnv && isLiteral && name.length > 3) prefixes.push(mention);
				continue;
			}
			if (written.size < MAX_WRITTEN && name.includes("_")) {
				written.set(name, written.get(name) ?? mention);
			}
			if (!isCode) continue;
			const isField =
				before.trim() === "" &&
				((hasSettings && /^\s?:/.test(after)) ||
					(readsEnv && SCHEMA_FIELD.test(after)));
			if (isField || isRead(before, after)) reads.push(mention);
			opened.push(mention);
		}
		if (isCode && TAKEN_APART.test(content)) reads.push(...opened);
	}
	return {
		isCode,
		examples: [],
		reads: reads.filter((mention) => !isPlatform(mention)),
		written: [...written.values()].filter((mention) => !isPlatform(mention)),
		prefixes,
	};
};

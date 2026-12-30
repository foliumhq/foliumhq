const logColors = ["gray", "red", "yellow", "green", "blue", "purple"] as const;

type LogColor = (typeof logColors)[number];

const ansiColors: Record<string, LogColor> = {
	31: "red",
	32: "green",
	33: "yellow",
	34: "blue",
	35: "purple",
	36: "blue",
	90: "gray",
	91: "red",
	92: "green",
	93: "yellow",
	94: "blue",
	95: "purple",
	96: "blue",
};

export type LogToken = { text: string; color: LogColor | null };

const syntaxPattern = new RegExp(
	[
		String.raw`(?<gray>"(?:[^"\\]|\\.)*"(?=\s*:)|\b\d{4}-\d\d-\d\d(?:[T ][\d:.,]+Z?)?|\b\d\d:\d\d:\d\d(?:[.,]\d+)?)`,
		String.raw`(?<red>"(?:error|fatal|panic)"|(?<![\w./-])(?:\w*Error|error|ERROR|ERR|fatal|FATAL|panic|PANIC)(?![\w./-])|[✗✘✖])`,
		String.raw`(?<yellow>"warn(?:ing)?"|(?<![\w./-])(?:[Ww]arn(?:ing)?|WARN(?:ING)?)(?![\w./-])|⚠)`,
		String.raw`(?<green>"(?:[^"\\]|\\(?:.|$))*(?:"|$)|[✓✔])`,
		String.raw`(?<blue>https?:\/\/[^\s"'<>]+|\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b)`,
		String.raw`(?<purple>\b\d+(?:\.\d+)*(?:ms|s|[kKMG]i?B|%)?(?!\w))`,
	].join("|"),
	"g",
);

function getBasicCode(layer: string, index: string | undefined) {
	if (layer === "48") return "49";
	const number = Number(index ?? 16);
	if (number < 8) return `${30 + number}`;
	return number < 16 ? `${82 + number}` : "39";
}

function getAnsiColor(style: string, current: LogColor | null) {
	const codes = style
		.replace(
			/\b([34]8);(?:5;(\d+)|2;\d+;\d+;\d+)/g,
			(_, layer: string, index?: string) => getBasicCode(layer, index),
		)
		.split(";");
	const color = codes
		.map((code) => ansiColors[code])
		.findLast((found) => found !== undefined);
	if (color !== undefined) return color;
	return codes.some((code) => ["", "0", "39"].includes(code)) ? null : current;
}

function readAnsi(start: string, parts: ReadonlyArray<string>) {
	const tokens: Array<LogToken> = [{ text: start, color: null }];
	let color: LogColor | null = null;
	for (const part of parts) {
		const [sequence = "", codes = "", command] =
			/^([\d;?]*)([A-Za-z])/.exec(part) ?? [];
		if (command === "m") color = getAnsiColor(codes, color);
		tokens.push({ text: part.slice(sequence.length), color });
	}
	return tokens;
}

export function highlightLog(text: string): ReadonlyArray<LogToken> {
	const [start = "", ...parts] = text.split("\u001B[");
	if (parts.length > 0) return readAnsi(start, parts);

	const tokens: Array<LogToken> = [];
	let end = 0;
	for (const { 0: match, index, groups = {} } of text.matchAll(syntaxPattern)) {
		const color = logColors.find((name) => groups[name] !== undefined) ?? null;
		tokens.push({ text: text.slice(end, index), color: null });
		tokens.push({ text: match, color });
		end = index + match.length;
	}
	tokens.push({ text: text.slice(end), color: null });
	return tokens;
}

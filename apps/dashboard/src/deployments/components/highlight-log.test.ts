import { expect, test } from "bun:test";
import { highlightLog } from "./highlight-log";

const getText = (line: string) =>
	highlightLog(line)
		.map(({ text }) => text)
		.join("");
const getColored = (line: string) =>
	highlightLog(line).flatMap(({ text, color }) =>
		color === null ? [] : [[text, color]],
	);

test("a line keeps its text, and its own colors win", () => {
	const json = String.raw`{"level":"error","msg":"say \"hi\"","ms":12.5}`;
	expect(getText(json)).toBe(json);
	expect(getColored(json)).toEqual([
		[`"level"`, "gray"],
		[`"error"`, "red"],
		[`"msg"`, "gray"],
		[String.raw`"say \"hi\""`, "green"],
		[`"ms"`, "gray"],
		["12.5", "purple"],
	]);

	const nest =
		"\u001B[32m[Nest] 1\u001B[39m \u001B[38;5;3m[App]\u001B[0m \u001B[31;1mERROR\u001B[0m 200";
	expect(getText(nest)).toBe("[Nest] 1 [App] ERROR 200");
	expect(getColored(nest)).toEqual([
		["[Nest] 1", "green"],
		["[App]", "yellow"],
		["ERROR", "red"],
	]);
});

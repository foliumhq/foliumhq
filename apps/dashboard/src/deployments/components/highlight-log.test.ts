import { expect, test } from "bun:test";
import { highlightLog } from "./highlight-log";

const getText = (line: string) =>
	highlightLog(line)
		.map(({ text }) => text)
		.join("");

test("a highlighted line keeps all its text", () => {
	const json = String.raw`{"level":"error","msg":"say \"hi\"","ms":12.5}`;
	expect(getText(json)).toBe(json);

	const nest =
		"\u001B[32m[Nest] 1\u001B[39m \u001B[38;5;3m[App]\u001B[0m \u001B[31;1mERROR\u001B[0m 200";
	expect(getText(nest)).toBe("[Nest] 1 [App] ERROR 200");
});

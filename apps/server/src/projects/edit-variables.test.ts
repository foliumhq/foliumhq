import { expect, test } from "bun:test";
import { Effect } from "effect";
import { editVariables } from "./edit-variables";
import { parseVariables } from "./parse-variables";

test("editing one variable leaves the others and the comments as they were", () => {
	const text = [
		"# LOG_LEVEL=debug",
		"LOG_LEVEL=info",
		'PRIVATE_KEY="-----BEGIN KEY-----',
		"LOG_LEVEL=inside the key",
		'-----END KEY-----" # rotate',
		"export OLD=1",
		"LAST=yes",
	].join("\n");
	const greeting = `it's #1 \\n "here"`;

	const edited = Effect.runSync(
		editVariables(text, { LOG_LEVEL: "warn", GREETING: greeting }, ["OLD"]),
	);

	expect(edited).toStartWith("# LOG_LEVEL=debug\n");
	expect(parseVariables(edited)).toEqual({
		LOG_LEVEL: "warn",
		PRIVATE_KEY:
			"-----BEGIN KEY-----\nLOG_LEVEL=inside the key\n-----END KEY-----",
		GREETING: greeting,
		LAST: "yes",
	});
	expect(
		Effect.runSync(Effect.flip(editVariables(text, { MIXED: "'`\" #" }, [])))
			._tag,
	).toBe("Unavailable");
});

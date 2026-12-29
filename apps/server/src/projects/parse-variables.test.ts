import { expect, test } from "bun:test";
import { findBadLine, parseVariables } from "./parse-variables";

test("a pasted .env keeps multi-line values and reports a line it can't use", () => {
	const text = [
		"# Don't commit this",
		'LOG_LEVEL=info # or "debug',
		"DATABASE_URL=postgres://folium@db/folium?sslmode=require",
		'PRIVATE_KEY="-----BEGIN KEY-----',
		"abc",
		'-----END KEY-----"',
		"EMPTY=",
	].join("\n");

	expect(findBadLine(text)).toBeUndefined();
	expect(parseVariables(text)).toEqual({
		LOG_LEVEL: "info",
		DATABASE_URL: "postgres://folium@db/folium?sslmode=require",
		PRIVATE_KEY: "-----BEGIN KEY-----\nabc\n-----END KEY-----",
		EMPTY: "",
	});
	expect(findBadLine(`AUTH_SECRET\n${text}`)).toBe("AUTH_SECRET");
	expect(findBadLine(`${text}\nAUTH_SECRET\nPORT=1 # "`)).toBe("AUTH_SECRET");
});

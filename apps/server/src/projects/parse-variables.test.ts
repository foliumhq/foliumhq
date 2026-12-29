import { expect, test } from "bun:test";
import { findBadLine, parseVariables } from "./parse-variables";

test("a pasted .env keeps multi-line values and reports a line it can't use", () => {
	const text = [
		"# Don't commit this",
		"DATABASE_URL=postgres://folium@db/folium?sslmode=require",
		'PRIVATE_KEY="-----BEGIN KEY-----',
		"abc",
		'-----END KEY-----"',
		"EMPTY=",
	].join("\n");

	expect(findBadLine(text)).toBeUndefined();
	expect(parseVariables(text)).toEqual({
		DATABASE_URL: "postgres://folium@db/folium?sslmode=require",
		PRIVATE_KEY: "-----BEGIN KEY-----\nabc\n-----END KEY-----",
		EMPTY: "",
	});
	expect(findBadLine(`${text}\nAUTH_SECRET`)).toBe("AUTH_SECRET");
});

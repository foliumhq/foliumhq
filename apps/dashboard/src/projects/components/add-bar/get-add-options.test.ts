import { expect, test } from "bun:test";
import { demoRepos } from "#api/services/demo-state";
import { getAddOptions } from "./get-add-options";

const digest = "a".repeat(64);

test.each([
	["https://github.com/acme/docs/tree/main", ["Deploy acme/docs"]],
	["github.com/acme/docs", ["Deploy acme/docs"]],
	["git@github.com:acme/docs.git", ["Deploy acme/docs"]],
	["ghcr.io/acme/worker:2", ["Run acme/worker:2"]],
	["localhost:5000/worker", ["Run worker"]],
	["docker pull nginx:latest", ["Run nginx:latest"]],
	[`nginx@sha256:${digest}`, [`Run nginx@sha256:${digest}`]],
	["acme/worker", ["Deploy acme/worker", "Run acme/worker"]],
	["foliumhq/docs", ["foliumhq/docs", "Run foliumhq/docs"]],
	["re", ["Redis", "Run re"]],
	["not an image", []],
])("%s offers the right ways to add it", (text, labels) => {
	const options = getAddOptions(null, text, demoRepos, null, false);
	expect(options.map(({ label }) => label)).toEqual(labels);
});

test("a name runs nothing until the repos it could match are in", () => {
	expect(getAddOptions(null, "docs", [], null, true)).toEqual([]);
	expect(getAddOptions(null, "acme/docs", [], null, true)).toEqual([]);
	expect(getAddOptions(null, "nginx:latest", [], null, true)).toHaveLength(1);
});

import { expect, test } from "bun:test";
import type { Repo } from "@foliumhq/api/repo";
import { DateTime } from "effect";
import { getAddOptions } from "./get-add-options";

const toRepo = (fullName: string, isOwn: boolean): Repo => ({
	fullName,
	isOwn,
	language: null,
	pushedAt: DateTime.makeUnsafe(0),
	isPrivate: false,
});
const repos = [
	toRepo("acme/worker-api", true),
	toRepo("acme/docs", true),
	toRepo("nginx/nginx", false),
];
const digest = "a".repeat(64);

test.each([
	["https://github.com/acme/docs/tree/main", ["Deploy acme/docs"]],
	["github.com/acme/site", ["Deploy acme/site"]],
	["git@github.com:acme/docs.git", ["Deploy acme/docs"]],
	["ghcr.io/acme/worker:2", ["Run acme/worker:2"]],
	["localhost:5000/worker", ["Run worker"]],
	["docker pull nginx:latest", ["Run nginx:latest"]],
	[`nginx@sha256:${digest}`, [`Run nginx@sha256:${digest}`]],
	["nginx", ["Run nginx"]],
	["docs", ["acme/docs", "Run docs"]],
	["acme/docs", ["acme/docs", "Run acme/docs"]],
	["acme/worker", ["Deploy acme/worker", "acme/worker-api", "Run acme/worker"]],
	["re", ["Redis", "Run re"]],
	["not an image", []],
])("%s offers the right ways to add it", (text, labels) => {
	const options = getAddOptions(null, text, repos, false);
	expect(options.map(({ label }) => label)).toEqual(labels);
});

test("a bare name runs nothing until the repos it could match are in", () => {
	expect(getAddOptions(null, "docs", [], true)).toEqual([]);
	expect(getAddOptions(null, "nginx:latest", [], true)).toHaveLength(1);
});

test("a repo search that matches nothing leaves Enter with nothing to pick", () => {
	expect(getAddOptions("repo", "my-new-repo", repos, false)).toEqual([]);
});

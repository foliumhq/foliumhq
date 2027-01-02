import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import ini from "highlight.js/lib/languages/ini";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import nginx from "highlight.js/lib/languages/nginx";
import properties from "highlight.js/lib/languages/properties";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { createLowlight } from "lowlight";
import type { LogToken } from "#deployments/components/highlight-log";

const MAX_LENGTH = 100_000;

const lowlight = createLowlight({
	bash,
	css,
	ini,
	javascript,
	json,
	markdown,
	nginx,
	properties,
	python,
	sql,
	typescript,
	xml,
	yaml,
});
lowlight.registerAlias({
	ini: ["cfg", "cnf", "env"],
	json: ["json5", "jsonl", "webmanifest"],
	nginx: ["conf", "vhost"],
});

type Tree = ReturnType<typeof lowlight.highlight>;
type Node = Tree["children"][number];

const colors: Partial<Record<string, LogToken["color"]>> = {
	"hljs-comment": "gray",
	"hljs-quote": "gray",
	"hljs-punctuation": "gray",
	"hljs-tag": "gray",
	"hljs-attr": "blue",
	"hljs-attribute": "blue",
	"hljs-name": "blue",
	"hljs-section": "blue",
	"hljs-title": "blue",
	"hljs-selector-tag": "blue",
	"hljs-selector-class": "blue",
	"hljs-string": "green",
	"hljs-regexp": "green",
	"hljs-link": "green",
	"hljs-number": "purple",
	"hljs-literal": "purple",
	"hljs-bullet": "purple",
	"hljs-symbol": "purple",
	"hljs-keyword": "yellow",
	"hljs-built_in": "yellow",
	"hljs-type": "yellow",
	"hljs-meta": "yellow",
	"hljs-variable": "yellow",
};

function getLanguage(path: string) {
	const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
	return name.startsWith(".env")
		? "env"
		: name.slice(name.lastIndexOf(".") + 1);
}

function readNode(
	node: Node,
	inherited: LogToken["color"],
): ReadonlyArray<LogToken> {
	if (node.type === "text") return [{ text: node.value, color: inherited }];
	if (node.type !== "element") return [];
	const { className } = node.properties;
	const [name] = Array.isArray(className) ? className : [];
	const color = colors[`${name}`] ?? inherited;
	return node.children.flatMap((child) => readNode(child, color));
}

export function highlightCode(
	path: string,
	text: string,
): ReadonlyArray<LogToken> {
	const language = getLanguage(path);
	if (text.length > MAX_LENGTH || !lowlight.registered(language)) {
		return [{ text, color: null }];
	}
	return lowlight
		.highlight(language, text)
		.children.flatMap((node) => readNode(node, null));
}

import { yaml } from "@codemirror/lang-yaml";
import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { css } from "@codemirror/legacy-modes/mode/css";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import {
	javascript,
	json,
	typescript,
} from "@codemirror/legacy-modes/mode/javascript";
import { nginx } from "@codemirror/legacy-modes/mode/nginx";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { python } from "@codemirror/legacy-modes/mode/python";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { html, xml } from "@codemirror/legacy-modes/mode/xml";

const languages: Partial<Record<string, StreamParser<unknown>>> = {
	bash: shell,
	cfg: properties,
	conf: nginx,
	css,
	dockerfile: dockerFile,
	env: properties,
	html,
	ini: properties,
	js: javascript,
	json,
	mjs: javascript,
	properties,
	py: python,
	sh: shell,
	sql: standardSQL,
	svg: xml,
	toml,
	ts: typescript,
	xml,
};

export function getLanguage(path: string) {
	const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
	const ending = name.slice(name.lastIndexOf(".") + 1);
	if (ending === "yml" || ending === "yaml") return yaml();
	const parser = languages[name.startsWith(".env") ? "env" : ending];
	return parser === undefined ? [] : StreamLanguage.define(parser);
}

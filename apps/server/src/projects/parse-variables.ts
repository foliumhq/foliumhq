import { parseEnv } from "node:util";
import { Schema } from "effect";

const Variables = Schema.Record(Schema.String, Schema.String);

export const parseVariables = (text: string) =>
	Schema.decodeUnknownSync(Variables)(parseEnv(text));

export const findBadLine = (text: string) =>
	text
		.replace(/^\s*#.*$/gm, "")
		.replace(/(['"`])[^]*?\1/g, "")
		.split("\n")
		.map((line) => line.trim())
		.find((line) => line !== "" && !line.includes("="));

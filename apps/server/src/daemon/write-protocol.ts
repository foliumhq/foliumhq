import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect, FileSystem, Schema } from "effect";
import {
	Desired,
	FileReply,
	FileRequest,
	NetworkCheck,
	NetworkVerdict,
	Registration,
	Report,
} from "./protocol";

const toJsonSchema = (schema: Schema.Codec<unknown, unknown>) => {
	const { jsonSchema } = Schema.toStandardJSONSchemaV1(schema)["~standard"];
	return JSON.stringify(jsonSchema.input({ target: "draft-07" }));
};

const toTaggedEnum = (json: string) =>
	json
		.replaceAll('"anyOf"', '"oneOf"')
		.replaceAll('"additionalProperties":true', '"additionalProperties":false');

const protocol = `{
	"title": "Protocol",
	"type": "object",
	"required": ["registration", "check", "verdict", "desired", "report", "fileRequest", "fileReply"],
	"properties": {
		"registration": ${toJsonSchema(Registration)},
		"check": ${toJsonSchema(NetworkCheck)},
		"verdict": ${toJsonSchema(NetworkVerdict)},
		"desired": ${toJsonSchema(Desired)},
		"report": ${toTaggedEnum(toJsonSchema(Report))},
		"fileRequest": ${toTaggedEnum(toJsonSchema(FileRequest))},
		"fileReply": ${toTaggedEnum(toJsonSchema(FileReply))}
	}
}`;

Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	yield* fs.writeFileString("../daemon/protocol.json", protocol);
}).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain);

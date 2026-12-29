import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { Effect, Option, Schema, Stream } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import {
	type Rpc,
	type RpcClientError,
	type RpcGroup,
	RpcSchema,
} from "effect/rpc";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { Output } from "../output";

type CallError =
	| Rpc.Error<RpcGroup.Rpcs<typeof FoliumRpc>>
	| RpcClientError.RpcClientError;

const calls = [...FoliumRpc.requests.keys()];

const readSchemas = (call: string) => {
	const rpc = FoliumRpc.requests.get(call) as unknown as Rpc.AnyWithProps;
	const { payloadSchema, successSchema } = rpc;
	const isStream = RpcSchema.isStreamSchema(successSchema);
	return {
		payload: payloadSchema as Schema.Codec<unknown>,
		result: (isStream
			? successSchema.success
			: successSchema) as Schema.Codec<unknown>,
	};
};

const runCall = Effect.fn("runCall")(function* (
	call: string,
	sent: Option.Option<string>,
) {
	const folium = yield* Folium;
	const output = yield* Output;
	const { payload, result: answer } = readSchemas(call);
	const json = Option.getOrElse(sent, () =>
		Schema.is(payload)(undefined) ? "null" : "{}",
	);
	const input = yield* Schema.decodeEffect(
		Schema.fromJsonString(Schema.toCodecJson(payload)),
	)(json).pipe(
		Effect.mapError(
			({ message }) =>
				new CliFailure({
					code: "bad_usage",
					message,
					next: [`folium api ${call} --schema`],
				}),
		),
	);
	const client = folium as unknown as Record<
		string,
		(
			input: unknown,
		) => Effect.Effect<unknown, CallError> | Stream.Stream<unknown, CallError>
	>;
	const result = client[call]?.(input);
	if (result === undefined) return;
	const print = Effect.fnUntraced(function* (value: unknown) {
		const encoded = yield* Schema.encodeEffect(Schema.toCodecJson(answer))(
			value,
		);
		yield* output.print(encoded, JSON.stringify(encoded, null, 2));
	});

	if (!Stream.isStream(result)) return yield* print(yield* result);
	if (call === "DeploymentLogs") return yield* Stream.runForEach(result, print);
	yield* print(yield* readNow(result));
});

export const api = Command.make(
	"api",
	{
		call: Argument.Literals("call", calls).pipe(
			Argument.withDescription("The call to make. Leave it out to list them"),
			Argument.withMetavar("call"),
			Argument.optional,
		),
		payload: Argument.String("payload").pipe(
			Argument.withDescription("What to send, as JSON"),
			Argument.optional,
		),
		schema: Flag.Boolean("schema").pipe(
			Flag.withDescription("Print the call’s JSON Schema instead of making it"),
			Flag.withDefault(false),
		),
	},
	Effect.fn("api")(function* ({ call, payload, schema }) {
		const output = yield* Output;
		if (Option.isNone(call)) {
			return yield* output.print(
				{ calls, next: ["folium api <call> --schema"] },
				calls.join("\n"),
			);
		}
		if (schema) {
			const schemas = readSchemas(call.value);
			const document = {
				payload: Schema.toJsonSchemaDocument(schemas.payload),
				result: Schema.toJsonSchemaDocument(schemas.result),
			};
			return yield* output.print(document, JSON.stringify(document, null, 2));
		}
		yield* runCall(call.value, payload).pipe(Effect.provide(Folium.layer));
	}),
).pipe(
	Command.withDescription(
		"Make any call the Folium canvas makes. Use it for what has no command",
	),
	Command.withExamples([
		{ command: "folium api", description: "List every call" },
		{
			command: "folium api Repos --schema",
			description: "See what a call takes and returns",
		},
		{ command: `folium api Repos '{"search":"vercel/"}'` },
	]),
);

import { Console, Context, Effect, Layer, Stdio } from "effect";
import { Flag, GlobalFlag } from "effect/cli";
import type { CliFailure } from "./cli-failure";

export const Json = GlobalFlag.Setting("json")({
	flag: Flag.Boolean("json").pipe(
		Flag.withDescription(
			"Print JSON. On by default when the output isn’t a terminal",
		),
		Flag.optional,
	),
});

const make = Effect.gen(function* () {
	const stdio = yield* Stdio.Stdio;
	const args = yield* stdio.args;
	const isTerminal = yield* stdio.stdoutIsTerminal;
	const isJson =
		args.includes("--json") || (!isTerminal && !args.includes("--no-json"));

	return {
		isJson,
		print: (value: unknown, text: string) =>
			Console.log(isJson ? JSON.stringify(value) : text),
		progress: (text: string) => (isJson ? Effect.void : Console.error(text)),
		fail: ({ code, message, next }: CliFailure) =>
			Console.error(
				isJson
					? JSON.stringify({ error: { code, message, next } })
					: [`Error: ${message}`, ...next.map((line) => `  ${line}`)].join(
							"\n",
						),
			),
	};
});

export class Output extends Context.Service<
	Output,
	Effect.Success<typeof make>
>()("cli/Output") {
	static readonly layer = Layer.effect(Output, make);
}

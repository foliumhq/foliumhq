import { Console, Effect, Layer } from "effect";
import { CliConfig, CliOutput, GlobalFlag } from "effect/cli";
import { CliFailure } from "./cli-failure";
import { Output } from "./output";

const agentHints = `
AGENT HINTS
  - Output is JSON when it isn’t a terminal, on one line. Use --no-json for text
  - No command asks questions. A failed one exits with 1 and prints
    {"error":{"code","message","next"}} to stderr. next has the commands to run
  - Name a service the way “folium list” prints it. No ids needed
  - Commands that deploy wait until the app is live or failed. Skip with --no-wait
  - “folium api” lists every call Folium has, for what has no command
  - “folium agent install” teaches this CLI to your coding agents`;

const Presenter = Layer.effect(
	CliOutput.Presenter,
	Effect.gen(function* () {
		const output = yield* Output;
		return {
			present: Effect.fnUntraced(function* (event) {
				if (event._tag === "InvalidInvocation") {
					return yield* output.fail(
						new CliFailure({
							code: "bad_usage",
							message: event.errors.map(({ message }) => message).join("\n"),
							next: [`${event.commandPath.join(" ")} --help`],
						}),
					);
				}
				yield* CliOutput.defaultPresenter.present(event);
				if (event._tag === "Help" && event.commandPath.length === 1) {
					yield* Console.log(agentHints);
				}
			}),
		};
	}),
);

export const Help = Layer.merge(
	Presenter,
	Layer.merge(
		CliOutput.layer(CliOutput.defaultFormatter({ globalFlags: "summary" })),
		CliConfig.layer({
			builtIns: [GlobalFlag.Help, GlobalFlag.Version, GlobalFlag.Completions],
		}),
	),
);

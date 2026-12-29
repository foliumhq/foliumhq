import { Command } from "effect/cli";
import { list } from "./list";
import { pull } from "./pull";
import { push } from "./push";
import { remove } from "./remove";
import { set } from "./set";

export const env = Command.make("env").pipe(
	Command.withDescription("Read and change a service’s variables"),
	Command.withSubcommands([list, set, remove, pull, push]),
);

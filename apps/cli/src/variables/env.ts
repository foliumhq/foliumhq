import { Command } from "effect/cli";
import { list } from "./list";
import { pull } from "./pull";
import { push } from "./push";
import { references } from "./references";
import { remove } from "./remove";
import { set } from "./set";

export const env = Command.make("env").pipe(
	Command.withDescription("Read and change a service’s variables"),
	Command.withSubcommands([list, references, set, remove, pull, push]),
);

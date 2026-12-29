import { Effect, FileSystem, Path } from "effect";
import { Command } from "effect/cli";
import skill from "../../skills/folium/SKILL.md" with { type: "text" };
import { homeFolder } from "../credentials";
import { Output } from "../output";

const install = Command.make(
	"install",
	{},
	Effect.fn("agent.install")(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const output = yield* Output;
		const home = yield* homeFolder;
		const claude = path.join(home, ".claude");
		const roots = [
			path.join(home, ".agents"),
			...((yield* fs.exists(claude)) ? [claude] : []),
		];
		const files = yield* Effect.forEach(
			roots,
			Effect.fnUntraced(function* (root) {
				const folder = path.join(root, "skills", "folium");
				const file = path.join(folder, "SKILL.md");
				yield* fs.makeDirectory(folder, { recursive: true });
				yield* fs.writeFileString(file, skill);
				return file;
			}),
		);
		yield* output.print(
			{ files },
			["Installed. Restart your agent to use it:", ...files].join("\n"),
		);
	}),
).pipe(
	Command.withDescription(
		"Install the Folium skill for Claude Code, Codex, Cursor and others",
	),
);

export const agent = Command.make("agent").pipe(
	Command.withDescription("Teach this CLI to your coding agents"),
	Command.withSubcommands([install]),
);

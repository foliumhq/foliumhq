import { createInterface } from "node:readline";
import type { DatabaseEngine } from "@foliumhq/api/project";
import { Console, Effect, Option, Ref, Stdio, Stream } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium } from "../folium";
import { Output } from "../output";
import { findService } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";
import { formatResult } from "./format-result";

const isFinished: Record<DatabaseEngine, (text: string) => boolean> = {
	postgres: (text) => text.trimEnd().endsWith(";"),
	redis: () => true,
};

const ask = Effect.fn("query.ask")(function* (
	{ id: serviceId, name }: { readonly id: string; readonly name: string },
	engine: DatabaseEngine,
) {
	const folium = yield* Folium;
	const typed = yield* Ref.make("");
	const lines = yield* Effect.acquireRelease(
		Effect.sync(() =>
			createInterface({
				input: process.stdin,
				output: process.stdout,
				prompt: `${name}> `,
			}),
		),
		(opened) => Effect.sync(() => opened.close()),
	);
	const cancelled = Effect.callback<void>((resume) => {
		const cancel = () => resume(Console.log("\nCancelled"));
		lines.once("SIGINT", cancel);
		return Effect.sync(() => lines.off("SIGINT", cancel));
	});
	lines.prompt();
	yield* Stream.fromAsyncIterable(lines, () => "closed" as const).pipe(
		Stream.takeWhile((line) => !["exit", "quit"].includes(line.trim())),
		Stream.runForEach(
			Effect.fnUntraced(function* (line) {
				const text = yield* Ref.updateAndGet(typed, (earlier) =>
					`${earlier}\n${line}`.trimStart(),
				);
				if (text === "" || !isFinished[engine](text)) return lines.prompt();
				yield* Ref.set(typed, "");
				yield* folium.RunQuery({ serviceId, text }).pipe(
					Effect.flatMap((results) =>
						Console.log(results.map(formatResult).join("\n\n")),
					),
					Effect.catchTag(["QueryFailed", "Unavailable"], ({ message }) =>
						Console.error(`Error: ${message}`),
					),
					Effect.raceFirst(cancelled),
				);
				lines.prompt();
			}),
		),
		Effect.catchIf(
			(error) => error === "closed",
			() => Effect.void,
		),
	);
}, Effect.scoped);

export const query = Command.make(
	"query",
	{
		database: Argument.String("database").pipe(
			Argument.withDescription("Database name, as “folium list” prints it"),
		),
		text: Argument.String("query").pipe(
			Argument.withDescription(
				"SQL or a Redis command. Leave it out to type them one by one, or pipe a file in",
			),
			Argument.optional,
		),
		project: projectFlag,
	},
	Effect.fn("query")(function* ({ database, text: sent, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const stdio = yield* Stdio.Stdio;
		const service = yield* findService(yield* openProject(wanted), database);
		const { source, name, id: serviceId } = service;
		if (source._tag !== "Database") {
			return yield* new CliFailure({
				code: "bad_usage",
				message: `${name} isn’t a database`,
				next: ["folium list"],
			});
		}
		const isTyping = Option.isNone(sent) && (yield* stdio.stdinIsTerminal);
		if (isTyping && !output.isJson) return yield* ask(service, source.engine);
		const text = Option.isSome(sent)
			? sent.value
			: isTyping
				? ""
				: yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString);
		if (text.trim() === "") {
			return yield* new CliFailure({
				code: "bad_usage",
				message: "Say what to run",
				next: [`folium query ${name} "<query>"`],
			});
		}
		const results = yield* folium.RunQuery({ serviceId, text });
		yield* output.print(
			{ results: results.map(({ _tag, ...result }) => result) },
			results.map(formatResult).join("\n\n"),
		);
	}),
).pipe(
	Command.withDescription(
		"Run SQL on a Postgres database, or commands on a Redis one. It can change data. Shows up to 1,000 rows and stops after 30 seconds",
	),
	Command.withShortDescription("Run SQL or Redis commands on a database"),
	Command.withExamples([
		{ command: "folium query postgres" },
		{ command: 'folium query postgres "select count(*) from users"' },
		{ command: 'folium query redis "get session:42"' },
		{ command: "folium query postgres < report.sql" },
	]),
	Command.provide(Folium.layer),
);

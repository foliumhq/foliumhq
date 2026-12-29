import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium } from "../folium";
import { formatTable } from "../format-table";
import { Output } from "../output";

const list = Command.make(
	"list",
	{
		search: Argument.String("search").pipe(
			Argument.withDescription("Part of a name, or an owner like vercel/"),
			Argument.optional,
		),
	},
	Effect.fn("repos.list")(function* ({ search }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { repos } = yield* folium.Repos({
			search: Option.getOrElse(search, () => ""),
			limit: 1_000,
		});
		yield* output.print(
			{ repos, next: ["folium deploy <owner/repo>", "folium repos add"] },
			repos.length === 0
				? "No repos found. Run folium repos add"
				: formatTable(
						repos.map(({ fullName, isPrivate, language }) => [
							fullName,
							isPrivate ? "Private" : "Public",
							language ?? "",
						]),
					),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List your GitHub repos, last pushed first"),
	Command.provide(Folium.layer),
);

const add = Command.make(
	"add",
	{},
	Effect.fn("repos.add")(function* () {
		const folium = yield* Folium;
		const output = yield* Output;
		const { connectUrl } = yield* folium.Repos({ search: "" });
		if (connectUrl === null) {
			return yield* new CliFailure({
				code: "unavailable",
				message:
					"This Folium has no GitHub App yet, so it only sees public repos",
				next: [],
			});
		}
		yield* output.print(
			{
				url: connectUrl,
				message: "Ask the person to open url and pick the repos Folium can see",
				next: ["folium repos list"],
			},
			`Open this page and pick the repos Folium can see:\n  ${connectUrl}`,
		);
	}),
).pipe(
	Command.withDescription(
		"Print the page where you pick which GitHub repos Folium can see",
	),
	Command.provide(Folium.layer),
);

export const repos = Command.make("repos").pipe(
	Command.withDescription("See your GitHub repos and give Folium more"),
	Command.withSubcommands([list, add]),
);

import {
	AllowedIp,
	getPublicUrl,
	type PublicAccess,
} from "@foliumhq/api/public-port";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium } from "../folium";
import { Output } from "../output";
import { findService } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

const databaseArgument = Argument.String("database").pipe(
	Argument.withDescription("Database name, as “folium list” prints it"),
);

const target = { database: databaseArgument, project: projectFlag };

const describeIps = (ips: ReadonlyArray<string>) =>
	ips.length === 0 ? "Any IP can connect" : `Only from ${ips.join(", ")}`;

const findDatabase = Effect.fn("findDatabase")(function* ({
	database,
	project,
}: {
	readonly database: string;
	readonly project: Parameters<typeof openProject>[0];
}) {
	return yield* findService(yield* openProject(project), database);
});

const findAccess = Effect.fn("findAccess")(function* (
	wanted: Parameters<typeof findDatabase>[0],
) {
	const { id, name, publicAccess } = yield* findDatabase(wanted);
	if (publicAccess === null) {
		return yield* new CliFailure({
			code: "not_found",
			message: `${name} isn’t public`,
			next: [`folium public on ${name}`],
		});
	}
	return { id, name, publicAccess };
});

const printAccess = Effect.fn("printAccess")(function* (
	serviceId: string,
	access: PublicAccess,
) {
	const folium = yield* Folium;
	const output = yield* Output;
	const password = yield* folium.PublicPassword({ serviceId });
	const url = getPublicUrl(access, password ?? "");
	yield* output.print(
		{ url, allowedIps: access.allowedIps },
		`${url}\n${describeIps(access.allowedIps)}`,
	);
});

const on = Command.make(
	"on",
	target,
	Effect.fn("public.on")(function* (wanted) {
		const folium = yield* Folium;
		const { id } = yield* findDatabase(wanted);
		yield* folium.OpenDatabase({ serviceId: id });
		const { publicAccess } = yield* findAccess(wanted);
		yield* printAccess(id, publicAccess);
	}),
).pipe(
	Command.withDescription(
		"Give a Postgres database a public URL, with TLS and its own login that can read and write data",
	),
	Command.withShortDescription("Give a database a public URL"),
	Command.withExamples([{ command: "folium public on postgres" }]),
	Command.provide(Folium.layer),
);

const off = Command.make(
	"off",
	target,
	Effect.fn("public.off")(function* (wanted) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { id, name } = yield* findDatabase(wanted);
		yield* folium.CloseDatabase({ serviceId: id });
		yield* output.print({ status: "private", name }, `${name} is private`);
	}),
).pipe(
	Command.withDescription(
		"Make a database private again, and close its public connections",
	),
	Command.provide(Folium.layer),
);

const url = Command.make(
	"url",
	target,
	Effect.fn("public.url")(function* (wanted) {
		const { id, publicAccess } = yield* findAccess(wanted);
		yield* printAccess(id, publicAccess);
	}),
).pipe(
	Command.withDescription("Print a database’s public URL and allowed IPs"),
	Command.provide(Folium.layer),
);

const renew = Command.make(
	"renew",
	target,
	Effect.fn("public.renew")(function* (wanted) {
		const folium = yield* Folium;
		const { id } = yield* findAccess(wanted);
		yield* folium.RenewPublicLogin({ serviceId: id });
		const { publicAccess } = yield* findAccess(wanted);
		yield* printAccess(id, publicAccess);
	}),
).pipe(
	Command.withDescription(
		"Replace a database’s public login. The old URL stops working",
	),
	Command.provide(Folium.layer),
);

const ipsArgument = Argument.String("ip").pipe(
	Argument.withDescription(
		"An IP like 203.0.113.7, or a range like 198.51.100.0/24",
	),
	Argument.withSchema(AllowedIp),
	Argument.variadic({ min: 1 }),
);

const changeIps = Effect.fn("changeIps")(function* (
	wanted: Parameters<typeof findDatabase>[0],
	change: {
		readonly added: ReadonlyArray<string>;
		readonly removed: ReadonlyArray<string>;
	},
) {
	const folium = yield* Folium;
	const output = yield* Output;
	const { id } = yield* findAccess(wanted);
	yield* folium.ChangeAllowedIps({ serviceId: id, ...change });
	const { allowedIps } = (yield* findAccess(wanted)).publicAccess;
	yield* output.print({ allowedIps }, describeIps(allowedIps));
});

const allow = Command.make(
	"allow",
	{ ...target, ips: ipsArgument },
	({ ips, ...wanted }) => changeIps(wanted, { added: ips, removed: [] }),
).pipe(
	Command.withDescription(
		"Let only these IPs reach a public database, next to the ones already allowed",
	),
	Command.withExamples([
		{ command: "folium public allow postgres 203.0.113.7 198.51.100.0/24" },
	]),
	Command.provide(Folium.layer),
);

const disallow = Command.make(
	"disallow",
	{ ...target, ips: ipsArgument },
	({ ips, ...wanted }) => changeIps(wanted, { added: [], removed: ips }),
).pipe(
	Command.withDescription(
		"Remove allowed IPs. With none left, any IP can connect",
	),
	Command.provide(Folium.layer),
);

export const publicAccess = Command.make("public").pipe(
	Command.withDescription(
		"Reach a Postgres database from outside, like Beekeeper or your laptop",
	),
	Command.withSubcommands([on, off, url, renew, allow, disallow]),
);

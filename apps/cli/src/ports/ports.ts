import { Port, type PortProtocol } from "@foliumhq/api/public-port";
import { Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

const portArgument = Argument.String("port").pipe(
	Argument.withDescription("Port the app listens on, like 25565"),
	Argument.withSchema(Schema.FiniteFromString.pipe(Schema.decodeTo(Port))),
);

const udpFlag = Flag.Boolean("udp").pipe(
	Flag.withDescription("Use UDP instead of TCP"),
	Flag.withDefault(false),
);

const getProtocol = (isUdp: boolean): PortProtocol => (isUdp ? "udp" : "tcp");

const list = Command.make(
	"list",
	{ project: projectFlag },
	Effect.fn("ports.list")(function* ({ project: wanted }) {
		const output = yield* Output;
		const { services } = yield* openProject(wanted);
		const ports = services.flatMap((service) =>
			service.publicPorts.map((port) => ({ ...port, service: service.name })),
		);
		yield* output.print(
			{ ports },
			ports.length === 0
				? "No public ports yet"
				: formatTable(
						ports.map(({ address, service, port, protocol }) => [
							address,
							service,
							`${port} ${protocol.toUpperCase()}`,
						]),
					),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List public ports with their addresses"),
	Command.provide(Folium.layer),
);

const open = Command.make(
	"open",
	{
		service: serviceArgument,
		port: portArgument,
		udp: udpFlag,
		project: projectFlag,
	},
	Effect.fn("ports.open")(function* ({ service, port, udp, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const protocol = getProtocol(udp);
		const { portId } = yield* folium.OpenPort({ serviceId, port, protocol });
		const { services } = yield* readNow(
			folium.Project({ projectId: project.id }),
		);
		const opened = services
			.flatMap(({ publicPorts }) => publicPorts)
			.filter(({ id }) => id === portId);
		for (const { address } of opened) {
			yield* output.print(
				{ address, protocol, port, next: ["folium ports list"] },
				`${address} now reaches port ${port} of ${service} over ${protocol.toUpperCase()}`,
			);
		}
	}),
).pipe(
	Command.withDescription(
		"Give a service a public TCP or UDP address, and print it",
	),
	Command.withExamples([
		{ command: "folium ports open minecraft 25565" },
		{ command: "folium ports open voice 9987 --udp" },
	]),
	Command.provide(Folium.layer),
);

const close = Command.make(
	"close",
	{
		service: serviceArgument,
		port: portArgument,
		udp: udpFlag,
		project: projectFlag,
	},
	Effect.fn("ports.close")(function* ({ service, port, udp, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const project = yield* openProject(wanted);
		const { publicPorts } = yield* findService(project, service);
		const protocol = getProtocol(udp);
		const found = publicPorts.find(
			(other) => other.port === port && other.protocol === protocol,
		);
		if (found === undefined) {
			return yield* new CliFailure({
				code: "not_found",
				message: `${service} has no public ${protocol.toUpperCase()} port ${port}`,
				next: ["folium ports list"],
			});
		}
		yield* folium.ClosePort({ portId: found.id });
		yield* output.print(
			{ status: "closed", address: found.address },
			`Closed ${found.address}`,
		);
	}),
).pipe(
	Command.withDescription("Close a public port"),
	Command.provide(Folium.layer),
);

export const ports = Command.make("ports").pipe(
	Command.withDescription("Open TCP and UDP ports of services to the internet"),
	Command.withSubcommands([list, open, close]),
);

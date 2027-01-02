import type { Domain } from "@foliumhq/api/domain";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { findOne } from "../find-one";
import { Folium, readNow } from "../folium";
import { formatTable } from "../format-table";
import { Output } from "../output";
import { findService, serviceArgument } from "../projects/find-service";
import { openProject, projectFlag } from "../projects/open-project";

const labels: Record<Domain["status"], string> = {
	"waiting-dns": "Waiting for DNS",
	issuing: "Getting a certificate",
	live: "Live",
	failed: "Failed",
};

const domainArgument = Argument.String("domain").pipe(
	Argument.withDescription("A domain you own, like example.com"),
);

const list = Command.make(
	"list",
	{ project: projectFlag },
	Effect.fn("domains.list")(function* ({ project: wanted }) {
		const output = yield* Output;
		const { services } = yield* openProject(wanted);
		const domains = services.flatMap((service) =>
			service.domains.map((domain) => ({ ...domain, service: service.name })),
		);
		yield* output.print(
			{ domains },
			domains.length === 0
				? "No domains yet"
				: formatTable(
						domains.map(({ name, service, status, error }) => [
							name,
							service,
							error ?? labels[status],
						]),
					),
		);
	}),
).pipe(
	Command.withAlias("ls"),
	Command.withDescription("List domains with their status and DNS records"),
	Command.provide(Folium.layer),
);

const add = Command.make(
	"add",
	{ service: serviceArgument, domain: domainArgument, project: projectFlag },
	Effect.fn("domains.add")(function* ({ service, domain, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const project = yield* openProject(wanted);
		const { id: serviceId } = yield* findService(project, service);
		const { domainId } = yield* folium.AddDomain({ serviceId, name: domain });
		const { services } = yield* readNow(
			folium.Project({ projectId: project.id }),
		);
		const added = services
			.flatMap(({ domains }) => domains)
			.filter(({ id }) => id === domainId);
		for (const { name, status, records } of added) {
			const table = formatTable(
				records.map(({ type, name, value }) => [type, name, value]),
			);
			yield* output.print(
				{ name, status, records, next: ["folium domains list"] },
				records.length === 0
					? `${name} goes live by itself`
					: `Add this where you bought ${name}, and it goes live by itself:
${table}`,
			);
		}
	}),
).pipe(
	Command.withDescription(
		"Put your own domain on a service, and print the DNS records it needs",
	),
	Command.withExamples([{ command: "folium domains add web example.com" }]),
	Command.provide(Folium.layer),
);

const remove = Command.make(
	"remove",
	{ domain: domainArgument, project: projectFlag },
	Effect.fn("domains.remove")(function* ({ domain, project: wanted }) {
		const folium = yield* Folium;
		const output = yield* Output;
		const { services } = yield* openProject(wanted);
		const found = yield* findOne(
			services.flatMap(({ domains }) => domains),
			domain,
			new CliFailure({
				code: "not_found",
				message: `${domain} isn’t in this project`,
				next: ["folium domains list"],
			}),
		);
		yield* folium.RemoveDomain({ domainId: found.id });
		yield* output.print(
			{ status: "removed", name: found.name },
			`Removed ${found.name}`,
		);
	}),
).pipe(
	Command.withAlias("rm"),
	Command.withDescription("Take a domain or a free address off its service"),
	Command.provide(Folium.layer),
);

export const domains = Command.make("domains").pipe(
	Command.withDescription("Put your own domains on services"),
	Command.withSubcommands([list, add, remove]),
);

import type { Project, Service } from "@foliumhq/api/project";
import type { Server } from "@foliumhq/api/server";
import {
	getProgressLabel,
	getServiceStatus,
	isDeploying,
} from "@foliumhq/api/service-status";
import { Effect, Option, Schedule, Stream } from "effect";
import { Flag } from "effect/cli";
import { CliFailure } from "../cli-failure";
import { Folium, readNow } from "../folium";
import { Output } from "../output";
import {
	formatServices,
	summarizeService,
} from "../projects/summarize-service";

export const waitFlag = Flag.Boolean("wait").pipe(
	Flag.withDescription(
		"Wait until it’s live or failed. On by default, --no-wait to skip",
	),
	Flag.withDefault(true),
);

const canRunOn = (
	{ services, connections }: Project,
	{ id: serviceId, placement, kind }: Service,
	{ id, status }: Server,
) => {
	const isApart = services.some(
		(other) =>
			other.kind === "database" &&
			other.placement.serverIds.length > 0 &&
			!other.placement.serverIds.includes(id) &&
			connections.some(({ from, to }) => from === serviceId && to === other.id),
	);
	const isPinned =
		!placement.isAutomatic ||
		(kind === "database" && placement.serverIds.length > 0);
	return (
		status === "online" &&
		!isApart &&
		(!isPinned || placement.serverIds.includes(id))
	);
};

const isIssuingAddress = ({ domains }: Service) =>
	domains.some(({ isFolium, status }) => isFolium && status === "issuing");

const getProblem = (service: Service) => {
	const { deployment, domains } = service;
	const status = getServiceStatus(service);
	if (status === "idle") return "Cancelled";
	if (status === "failed") return deployment?.error ?? "Failed";
	return (
		domains.find(({ isFolium, status }) => isFolium && status === "failed")
			?.error ?? null
	);
};

const checkServers = Effect.fn("checkServers")(function* (
	project: Project,
	services: ReadonlyArray<Service>,
) {
	const waiting = services.filter(
		(service) =>
			getServiceStatus(service) === "deploy" &&
			service.deployment?.deploy.status === "waiting",
	);
	if (waiting.length === 0) return;
	const folium = yield* Folium;
	const { organizationId } = project;
	const servers = yield* readNow(folium.Servers({ organizationId }));
	const stuck = waiting.filter(
		(service) => !servers.some((server) => canRunOn(project, service, server)),
	);
	if (stuck.length === 0) return;
	const names = stuck.map(({ name }) => name).join(", ");
	return yield* new CliFailure({
		code: "no_server",
		message: `No server is online for ${names}. It deploys by itself once one is`,
		next: ["folium servers list", "folium servers add"],
	});
});

type Selection = {
	readonly projectId: string;
	readonly isOurs: (service: Service) => boolean;
	readonly importId?: string;
	readonly hasChanged?: boolean;
};

const failWhenDisconnected = Effect.gen(function* () {
	const folium = yield* Folium;
	return yield* readNow(folium.Session({})).pipe(
		Effect.retry({ times: 5 }),
		Effect.repeat(Schedule.spaced("15 seconds")),
		Effect.andThen(Effect.never),
		Effect.mapError(
			() =>
				new CliFailure({
					code: "unreachable",
					message:
						"Lost the connection to Folium. The deployment may still be running",
					next: ["folium list"],
				}),
		),
	);
});

const waitForServices = Effect.fn("waitForServices")(function* ({
	projectId,
	isOurs,
	importId,
}: Selection) {
	const folium = yield* Folium;
	const output = yield* Output;
	const shown = new Map<string, string>();
	const show = (key: string, text: string) => {
		if (shown.get(key) === text) return Effect.void;
		shown.set(key, text);
		return output.progress(text);
	};

	const settled = yield* folium.Project({ projectId }).pipe(
		Stream.mapEffect(
			Effect.fnUntraced(function* (project) {
				const imports = project.imports.filter(({ id }) => id === importId);
				for (const { id, repo, error } of imports) {
					if (error !== null) {
						yield* folium.RemoveImport({ importId: id });
						return yield* new CliFailure({
							code: "deploy_failed",
							message: error,
							next: [],
						});
					}
					yield* show(id, `Reading ${repo}`);
				}

				const services = project.services.filter(isOurs);
				for (const service of services) {
					const { id, name, deployment } = service;
					const label =
						deployment === null
							? null
							: getProgressLabel(deployment, getServiceStatus(service));
					if (isDeploying(service)) yield* show(id, `${name}: ${label}`);
					else if (isIssuingAddress(service)) {
						yield* show(id, `${name}: Setting up its address`);
					}
				}
				yield* checkServers(project, services);
				const isSettled =
					imports.length === 0 &&
					!services.some(
						(service) => isDeploying(service) || isIssuingAddress(service),
					);
				return isSettled ? Option.some(services) : Option.none();
			}),
		),
		Stream.filter(Option.isSome),
		Stream.runHead,
		Effect.raceFirst(failWhenDisconnected),
	);
	const services = settled.pipe(
		Option.flatten,
		Option.getOrElse((): ReadonlyArray<Service> => []),
	);

	if (services.length === 0) {
		return yield* new CliFailure({
			code: "deploy_failed",
			message: "No new service showed up. Check what is in the project",
			next: ["folium list"],
		});
	}

	const broken = services.filter((service) => getProblem(service) !== null);
	if (broken.length > 0) {
		return yield* new CliFailure({
			code: "deploy_failed",
			message: broken
				.map((service) => `${service.name}: ${getProblem(service)}`)
				.join("\n"),
			next: broken.map(({ name }) => `folium logs ${name}`),
		});
	}
	yield* output.print(
		{ services: services.map(summarizeService) },
		formatServices(services),
	);
});

export const finishDeploy = Effect.fn("finishDeploy")(function* (
	isWaiting: boolean,
	selection: Selection,
) {
	const output = yield* Output;
	if (selection.hasChanged === false) {
		return yield* output.print({ status: "unchanged" }, "Nothing changed");
	}
	if (isWaiting) return yield* waitForServices(selection);
	yield* output.print(
		{ status: "started", next: ["folium list"] },
		"Started. See it with folium list",
	);
});

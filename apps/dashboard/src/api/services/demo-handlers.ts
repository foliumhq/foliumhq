import type { DatabaseUser } from "@foliumhq/api/database";
import type { Deployment, LogLine, Phase } from "@foliumhq/api/deployment";
import type { Domain } from "@foliumhq/api/domain";
import { FoliumRpc } from "@foliumhq/api/folium-rpc";
import { getFreeColumn } from "@foliumhq/api/get-free-column";
import { NotFound } from "@foliumhq/api/not-found";
import { getImageName } from "@foliumhq/api/parse-image";
import { pickFreeName } from "@foliumhq/api/pick-free-name";
import type {
	DatabaseEngine,
	Project,
	ProjectStart,
	Service,
} from "@foliumhq/api/project";
import type { Server } from "@foliumhq/api/server";
import { summarizeProject } from "@foliumhq/api/summarize-project";
import { Unavailable } from "@foliumhq/api/unavailable";
import {
	DateTime,
	Effect,
	FiberMap,
	Predicate,
	Stream,
	SubscriptionRef,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { makeDemoDatabases } from "./demo-databases";
import { demoDeployments, phaseLogs } from "./demo-deployments";
import { listDemoFiles } from "./demo-files";
import {
	type DemoOrganizations,
	demoUser,
	makeDemoOrganizations,
} from "./demo-organizations";
import { demoRepos, demoState, toInternalAddress } from "./demo-state";
import { editDemoVariables, parseDemoVariables } from "./demo-variables";

type DemoServer = Server & { organizationId: string };

export type DemoState = DemoOrganizations & {
	projects: ReadonlyArray<Project>;
	servers: ReadonlyArray<DemoServer>;
	deletedServices: ReadonlyArray<{
		projectId: string;
		service: Service;
		purgeAt: DateTime.Utc;
	}>;
	deletedServers: ReadonlyArray<{ server: DemoServer; purgeAt: DateTime.Utc }>;
	pastDeployments: ReadonlyArray<Deployment>;
	logs: ReadonlyMap<string, ReadonlyArray<LogLine>>;
	variables: ReadonlyMap<string, string>;
	files: ReadonlyMap<string, ReadonlyMap<string, Uint8Array>>;
	databaseUsers: ReadonlyMap<string, ReadonlyArray<DatabaseUser>>;
	extensions: ReadonlyMap<string, ReadonlyArray<string>>;
	suggestions: ReadonlyMap<
		string,
		ReadonlyArray<{ name: string; place: string }>
	>;
	deploymentCount: number;
};

type PhaseName = LogLine["phase"];

const databaseVariables: Record<DatabaseEngine, string> = {
	postgres: "DATABASE_URL",
	redis: "REDIS_URL",
};

const getOfferedNames = ({ source, port }: Service) => {
	const address = ["PRIVATE_HOST", ...(port === null ? [] : ["PRIVATE_PORT"])];
	return source._tag === "Database"
		? [databaseVariables[source.engine], "USER", "PASSWORD", ...address]
		: address;
};

type NewService = Pick<Service, "id" | "name" | "kind" | "source" | "port">;

const pending: Phase = {
	status: "pending",
	where: null,
	startedAt: null,
	finishedAt: null,
};

function getProjectName(start: ProjectStart) {
	switch (start._tag) {
		case "Repo":
			return start.repo.split("/")[1] ?? start.repo;
		case "Database":
			return start.engine;
		case "Empty":
			return start.name;
	}
}

const getFreeName = ({ services }: Project, name: string) =>
	pickFreeName(
		name,
		services.map((other) => other.name),
	);

function withProject(
	state: DemoState,
	projectId: string,
	change: (project: Project) => Project,
): DemoState {
	return {
		...state,
		projects: state.projects.map((project) =>
			project.id === projectId ? change(project) : project,
		),
	};
}

function withService(
	state: DemoState,
	serviceId: string,
	change: (service: Service) => Service,
): DemoState {
	return {
		...state,
		projects: state.projects.map((project) => ({
			...project,
			services: project.services.map((service) =>
				service.id === serviceId ? change(service) : service,
			),
		})),
	};
}

function withDeployment(
	state: DemoState,
	serviceId: string,
	change: (deployment: Deployment) => Deployment,
): DemoState {
	return withService(state, serviceId, (service) =>
		service.deployment === null
			? service
			: { ...service, deployment: change(service.deployment) },
	);
}

function withDomain(
	state: DemoState,
	domainId: string,
	change: (domain: Domain) => Domain,
): DemoState {
	return {
		...state,
		projects: state.projects.map((project) => ({
			...project,
			services: project.services.map((service) => ({
				...service,
				domains: service.domains.map((domain) =>
					domain.id === domainId ? change(domain) : domain,
				),
			})),
		})),
	};
}

function withServerName(
	state: DemoState,
	server: DemoState["servers"][number],
	name: string,
): DemoState {
	const renamePhase = (phase: Phase): Phase => ({
		...phase,
		where:
			phase.where === null
				? null
				: phase.where
						.split(" · ")
						.map((where) => (where === server.name ? name : where))
						.join(" · "),
	});
	return {
		...state,
		servers: state.servers.map((other) =>
			other.id === server.id ? { ...other, name } : other,
		),
		projects: state.projects.map((project) =>
			project.organizationId === server.organizationId
				? {
						...project,
						services: project.services.map((service) => ({
							...service,
							deployment: service.deployment && {
								...service.deployment,
								deploy: renamePhase(service.deployment.deploy),
								start: renamePhase(service.deployment.start),
							},
						})),
					}
				: project,
		),
	};
}

function getDeployments(
	{ projects, pastDeployments }: DemoState,
	serviceId: string,
) {
	return [
		...projects
			.flatMap(({ services }) => services)
			.flatMap(({ deployment }) => deployment ?? []),
		...pastDeployments,
	].filter((deployment) => deployment.serviceId === serviceId);
}

function withReplaced(state: DemoState, serviceId: string): DemoState {
	return {
		...state,
		pastDeployments: state.pastDeployments.map((deployment) =>
			deployment.serviceId === serviceId && deployment.status === "live"
				? { ...deployment, status: "replaced" }
				: deployment,
		),
	};
}

function withNewDeployment(
	state: DemoState,
	serviceId: string,
	commit: Deployment["commit"],
	createdAt: DateTime.Utc,
): DemoState {
	const deploymentCount = state.deploymentCount + 1;
	const replaced = getDeployments(state, serviceId).slice(0, 1);
	const pastDeployments = [
		...replaced.map((deployment) =>
			deployment.status === "running"
				? { ...deployment, status: "cancelled" as const }
				: deployment,
		),
		...state.pastDeployments,
	];
	const next = { ...state, deploymentCount, pastDeployments };
	return withService(next, serviceId, (service) => ({
		...service,
		deployment: {
			id: `deployment-${deploymentCount}`,
			serviceId,
			commit,
			status: "running",
			build: pending,
			deploy: { ...pending, status: "waiting" },
			start: pending,
			error: null,
			createdAt,
		},
	}));
}

function withoutServices(
	state: DemoState,
	serviceIds: ReadonlyArray<string>,
	purgeAt: DateTime.Utc,
): DemoState {
	return {
		...state,
		deletedServices: [
			...state.deletedServices,
			...state.projects.flatMap(({ id: projectId, services }) =>
				services
					.filter(({ id }) => serviceIds.includes(id))
					.map((service) => ({ projectId, service, purgeAt })),
			),
		],
		projects: state.projects.map((project) => ({
			...project,
			services: project.services.filter(({ id }) => !serviceIds.includes(id)),
		})),
	};
}

function withRestoredServices(
	state: DemoState,
	serviceIds: ReadonlyArray<string>,
): DemoState {
	const restored = state.deletedServices.filter(({ service }) =>
		serviceIds.includes(service.id),
	);
	return {
		...state,
		deletedServices: state.deletedServices.filter(
			(entry) => !restored.includes(entry),
		),
		projects: state.projects.map((project) => ({
			...project,
			services: [
				...project.services,
				...restored
					.filter(({ projectId }) => projectId === project.id)
					.map(({ service }) => ({
						...service,
						name: getFreeName(project, service.name),
					})),
			],
		})),
	};
}

export const DemoHandlers = FoliumRpc.toLayer(
	Effect.gen(function* () {
		const state = yield* SubscriptionRef.make<DemoState>({
			...demoState,
			...demoDeployments,
		});
		const fibers = yield* FiberMap.make<string>();

		const watch = <A>(select: (state: DemoState) => A) =>
			SubscriptionRef.changes(state).pipe(Stream.map(select), Stream.changes);

		const findProject = Effect.fnUntraced(function* (projectId: string) {
			const { projects } = yield* SubscriptionRef.get(state);
			const project = projects.find(({ id }) => id === projectId);
			if (project === undefined) {
				return yield* new NotFound({ entity: "project", id: projectId });
			}
			return project;
		});

		const findService = Effect.fnUntraced(function* (serviceId: string) {
			const { projects } = yield* SubscriptionRef.get(state);
			const found = projects.flatMap((project) =>
				project.services
					.filter(({ id }) => id === serviceId)
					.map((service) => ({ service, project })),
			)[0];
			if (found === undefined) {
				return yield* new NotFound({ entity: "service", id: serviceId });
			}
			return found;
		});

		const runPhase = Effect.fnUntraced(function* (
			serviceId: string,
			deploymentId: string,
			phase: PhaseName,
			where: string,
		) {
			const startedAt = yield* DateTime.now;
			yield* SubscriptionRef.update(state, (current) =>
				withDeployment(current, serviceId, (deployment) => ({
					...deployment,
					[phase]: { status: "running", where, startedAt, finishedAt: null },
				})),
			);
			for (const text of phaseLogs[phase]) {
				yield* Effect.sleep("600 millis");
				const at = yield* DateTime.now;
				yield* SubscriptionRef.update(state, (current) => {
					const lines = current.logs.get(deploymentId) ?? [];
					return {
						...current,
						logs: new Map(current.logs).set(deploymentId, [
							...lines,
							{ line: lines.length, phase, at, text },
						]),
					};
				});
			}
			const finishedAt = yield* DateTime.now;
			yield* SubscriptionRef.update(state, (current) =>
				withDeployment(current, serviceId, (deployment) => ({
					...deployment,
					[phase]: { status: "done", where, startedAt, finishedAt },
				})),
			);
		});

		const receiveImage = Effect.fnUntraced(function* (serviceId: string) {
			for (const megabytes of [12, 24, 36, 48, 60, 72, 84]) {
				yield* Effect.sleep("150 millis");
				yield* SubscriptionRef.update(state, (current) =>
					withDeployment(current, serviceId, (deployment) => ({
						...deployment,
						deploy: {
							...deployment.deploy,
							received: { megabytes, totalMegabytes: 84 },
						},
					})),
				);
			}
		});

		const deploy = Effect.fnUntraced(function* (
			serviceId: string,
			deploymentId: string,
		) {
			const { project } = yield* findService(serviceId);
			yield* runPhase(serviceId, deploymentId, "build", "Folium");
			yield* SubscriptionRef.update(state, (current) =>
				withDeployment(current, serviceId, (deployment) => ({
					...deployment,
					deploy: { ...pending, status: "waiting" },
				})),
			);
			yield* SubscriptionRef.changes(state).pipe(
				Stream.map(({ servers }) =>
					servers
						.filter(
							({ organizationId, status }) =>
								organizationId === project.organizationId &&
								status === "online",
						)
						.toSorted((a, b) => b.freePercent - a.freePercent)
						.at(0),
				),
				Stream.filter(Predicate.isNotUndefined),
				Stream.take(1),
				Stream.runForEach((server) =>
					SubscriptionRef.update(state, (current) =>
						withService(current, serviceId, (service) =>
							service.placement.serverIds.length > 0
								? service
								: {
										...service,
										placement: { ...service.placement, serverIds: [server.id] },
									},
						),
					),
				),
			);
			const current = yield* SubscriptionRef.get(state);
			const { service } = yield* findService(serviceId);
			const where = current.servers
				.filter(({ id }) => service.placement.serverIds.includes(id))
				.map(({ name }) => name)
				.join(" · ");
			yield* Effect.all(
				[
					runPhase(serviceId, deploymentId, "deploy", where),
					receiveImage(serviceId),
				],
				{ concurrency: "unbounded" },
			);
			yield* runPhase(serviceId, deploymentId, "start", where);
			yield* SubscriptionRef.update(state, (latest) =>
				withService(withReplaced(latest, serviceId), serviceId, (live) => ({
					...live,
					...(live.source._tag === "Repo" &&
						live.port !== null &&
						!live.isServing &&
						live.domains.length === 0 && {
							domains: [
								{
									id: `${live.id}-folium`,
									name:
										live.kind === "site"
											? `${project.name}.folium.run`
											: `${project.name}-${live.name}.folium.run`,
									isFolium: true,
									status: "live",
									dnsHost: null,
									records: [],
									error: null,
								},
							],
							...(live.kind === "site" && {
								previewUrl: "/assets/folium-preview.webp",
							}),
						}),
					deployment:
						live.deployment === null
							? null
							: { ...live.deployment, status: "live" },
					internalAddress: toInternalAddress(live),
					isServing: true,
					isServerOffline: false,
				})),
			);
		});

		const startDeployment = Effect.fnUntraced(function* (
			serviceId: string,
			commit: Deployment["commit"],
		) {
			const createdAt = yield* DateTime.now;
			const { deploymentCount } = yield* SubscriptionRef.updateAndGet(
				state,
				(current) => withNewDeployment(current, serviceId, commit, createdAt),
			);
			yield* FiberMap.run(
				fibers,
				serviceId,
				deploy(serviceId, `deployment-${deploymentCount}`).pipe(Effect.ignore),
			);
		});

		const saveVariables = Effect.fnUntraced(function* (
			serviceId: string,
			change: (saved: string) => string,
		) {
			const { service } = yield* findService(serviceId);
			yield* SubscriptionRef.update(state, (current) => ({
				...current,
				variables: new Map(current.variables).set(
					serviceId,
					change(current.variables.get(serviceId) ?? ""),
				),
			}));
			yield* startDeployment(
				serviceId,
				service.deployment === null ? null : service.deployment.commit,
			);
			return { hasChanged: true, redeployedIds: [serviceId] };
		});

		const addServices = Effect.fnUntraced(function* (
			projectId: string,
			services: ReadonlyArray<NewService>,
			commit: Deployment["commit"],
		) {
			yield* findProject(projectId);
			yield* SubscriptionRef.update(state, (current) =>
				withProject(current, projectId, (project) => ({
					...project,
					services: [
						...project.services,
						...services.map((service, index) => ({
							...service,
							name: getFreeName(project, service.name),
							importId: null,
							position: {
								column:
									getFreeColumn(
										project.services.map(({ position }) => position.column),
									) + index,
								row: 0,
							},
							placement: { isAutomatic: true, serverIds: [] },
							settings: { startCommand: null, healthPath: null },
							deploysOnPush: true,
							domains: [],
							publicPorts: [],
							volume: null,
							internalAddress: null,
							deployment: null,
							isServing: false,
							isServerOffline: false,
							previewUrl: null,
						})),
					],
				})),
			);
			yield* Effect.forEach(services, ({ id }) => startDeployment(id, commit));
		});

		const readRepo = Effect.fnUntraced(function* (
			projectId: string,
			repo: string,
		) {
			yield* Effect.sleep("1400 millis");
			const site = SecureRandom.uuidV4Unsafe();
			const api = SecureRandom.uuidV4Unsafe();
			yield* SubscriptionRef.update(state, (current) =>
				withProject(current, projectId, (project) => ({
					...project,
					imports: project.imports.filter((entry) => entry.repo !== repo),
					connections: [...project.connections, { from: site, to: api }],
				})),
			);
			yield* addServices(
				projectId,
				[
					{
						id: site,
						name: "site",
						kind: "site",
						source: {
							_tag: "Repo",
							repo,
							branch: "main",
							directory: "apps/dashboard",
							summary: "Vite on Bun",
						},
						port: 3002,
					},
					{
						id: api,
						name: "api",
						kind: "api",
						source: {
							_tag: "Repo",
							repo,
							branch: "main",
							directory: "apps/server",
							summary: "Bun",
						},
						port: 3000,
					},
				],
				{
					sha: "d2a8f1d",
					message: "Catch Effect mistakes while type-checking",
					branch: "main",
				},
			);
		});

		const deployRepo = Effect.fnUntraced(function* (
			projectId: string,
			repo: string,
		) {
			yield* findProject(projectId);
			yield* SubscriptionRef.update(state, (current) =>
				withProject(current, projectId, (project) => ({
					...project,
					imports: [
						...project.imports,
						{ id: repo, repo, status: "reading", error: null },
					],
				})),
			);
			yield* FiberMap.run(
				fibers,
				`${projectId}-${repo}`,
				readRepo(projectId, repo).pipe(Effect.ignore),
			);
			return { importId: repo };
		});

		const addService = Effect.fnUntraced(function* (
			projectId: string,
			service: Omit<NewService, "id">,
		) {
			const serviceId = SecureRandom.uuidV4Unsafe();
			yield* addServices(projectId, [{ ...service, id: serviceId }], null);
			return { serviceId };
		});

		const addDatabase = (projectId: string, engine: DatabaseEngine) =>
			addService(projectId, {
				name: engine,
				kind: "database",
				source: {
					_tag: "Database",
					engine,
					version: engine === "postgres" ? "17.2" : "7.4",
				},
				port: engine === "postgres" ? 5432 : 6379,
			});

		const connectServer = Effect.fnUntraced(function* (serverId: string) {
			for (const status of ["connecting", "online"] as const) {
				yield* Effect.sleep("1800 millis");
				yield* SubscriptionRef.update(state, (current) => ({
					...current,
					servers: current.servers.map((server) =>
						server.id === serverId ? { ...server, status } : server,
					),
				}));
			}
		});

		const issueCertificate = Effect.fnUntraced(function* (domainId: string) {
			for (const status of ["issuing", "live"] as const) {
				yield* Effect.sleep("1500 millis");
				yield* SubscriptionRef.update(state, (current) =>
					withDomain(current, domainId, (domain) => ({ ...domain, status })),
				);
			}
		});

		const inSevenDays = Effect.map(DateTime.now, DateTime.add({ days: 7 }));

		const restoreServices = Effect.fnUntraced(function* (
			serviceIds: ReadonlyArray<string>,
		) {
			yield* SubscriptionRef.update(state, (current) =>
				withRestoredServices(current, serviceIds),
			);
			for (const id of serviceIds) {
				const { service } = yield* findService(id);
				yield* startDeployment(id, service.deployment?.commit ?? null);
			}
		});

		const isOnServer = (serverId: string) => (service: Service) =>
			service.placement.serverIds.includes(serverId);

		const redeploy = Effect.fnUntraced(function* (serviceId: string) {
			const { service } = yield* findService(serviceId);
			yield* startDeployment(serviceId, service.deployment?.commit ?? null);
		});

		const changeFiles = (
			serviceId: string,
			change: (
				files: ReadonlyMap<string, Uint8Array>,
			) => ReadonlyMap<string, Uint8Array>,
		) =>
			SubscriptionRef.update(state, (current) => ({
				...current,
				files: new Map(current.files).set(
					serviceId,
					change(current.files.get(serviceId) ?? new Map()),
				),
			}));

		return FoliumRpc.of({
			...makeDemoOrganizations(state),
			...makeDemoDatabases(state),
			Session: () =>
				watch(({ projects, organizations, members }) => ({
					user: demoUser,
					organizations: members
						.filter(({ userId }) => userId === demoUser.id)
						.flatMap(({ organizationId, role }) =>
							organizations
								.filter(({ id }) => id === organizationId)
								.map((organization) => ({ ...organization, role })),
						)
						.map((organization) => ({
							...organization,
							projects: projects
								.filter(
									({ organizationId }) => organizationId === organization.id,
								)
								.map(({ id, name }) => ({ id, name })),
						})),
					openProjectId: projects.some(({ id }) => id === "website")
						? "website"
						: null,
				})),
			Project: ({ projectId }) =>
				Stream.fromEffect(findProject(projectId)).pipe(
					Stream.flatMap(() =>
						watch(({ projects }) =>
							projects.find(({ id }) => id === projectId),
						),
					),
					Stream.filter(Predicate.isNotUndefined),
				),
			Projects: ({ organizationId }) =>
				watch(({ projects }) =>
					projects
						.filter((project) => project.organizationId === organizationId)
						.map(summarizeProject),
				),
			CreateProject: Effect.fnUntraced(function* ({ organizationId, start }) {
				const id = SecureRandom.uuidV4Unsafe();
				yield* SubscriptionRef.update(state, (current) => ({
					...current,
					projects: [
						...current.projects,
						{
							id,
							name: getProjectName(start),
							organizationId,
							services: [],
							connections: [],
							imports: [],
						},
					],
				}));
				if (start._tag === "Repo") yield* deployRepo(id, start.repo);
				if (start._tag === "Database") yield* addDatabase(id, start.engine);
				return { projectId: id };
			}),
			RenameProject: Effect.fnUntraced(function* ({ projectId, name }) {
				yield* findProject(projectId);
				yield* SubscriptionRef.update(state, (current) =>
					withProject(current, projectId, (project) => ({ ...project, name })),
				);
			}),
			DeleteProject: Effect.fnUntraced(function* ({ projectId }) {
				const { services } = yield* findProject(projectId);
				yield* Effect.forEach(services, ({ id }) =>
					FiberMap.remove(fibers, id),
				);
				yield* SubscriptionRef.update(state, (current) => ({
					...current,
					projects: current.projects.filter(({ id }) => id !== projectId),
				}));
			}),
			Servers: ({ organizationId }) =>
				watch(({ servers }) =>
					servers.filter((server) => server.organizationId === organizationId),
				),
			Deployments: ({ serviceId }) =>
				watch((current) => getDeployments(current, serviceId)),
			DeploymentLogs: ({ deploymentId }) =>
				SubscriptionRef.changes(state).pipe(
					Stream.mapAccum(
						() => 0,
						(seen, { logs }) => {
							const lines = logs.get(deploymentId) ?? [];
							return [lines.length, lines.slice(seen)] as const;
						},
					),
				),
			Repos: ({ search }) =>
				Effect.succeed({
					repos: demoRepos.filter(({ fullName }) => fullName.includes(search)),
					connectUrl: null,
				}),
			ServerOffers: () =>
				Effect.succeed([
					{
						provider: "vultr" as const,
						specs: "1 vCPU · 1 GB",
						location: "Frankfurt",
						pricePerMonth: 5,
					},
					{
						provider: "digitalocean" as const,
						specs: "1 vCPU · 1 GB",
						location: "Frankfurt",
						pricePerMonth: 6,
					},
				]),
			DeployRepo: ({ projectId, repo }) => deployRepo(projectId, repo),
			AddDatabase: ({ projectId, engine }) => addDatabase(projectId, engine),
			AddImage: ({ projectId, image }) =>
				addService(projectId, {
					name: getImageName(image),
					kind: "api",
					source: { _tag: "Image", image },
					port: null,
				}),
			SetPlacement: Effect.fnUntraced(function* ({ serviceId, placement }) {
				yield* findService(serviceId);
				yield* SubscriptionRef.update(state, (current) =>
					withService(current, serviceId, (service) => ({
						...service,
						placement,
					})),
				);
				return { hasChanged: true };
			}),
			SetSettings: Effect.fnUntraced(function* ({
				serviceId,
				settings,
				branch = "main",
			}) {
				const { service } = yield* findService(serviceId);
				yield* SubscriptionRef.update(state, (current) =>
					withService(current, serviceId, (found) => ({
						...found,
						settings,
						source:
							found.source._tag === "Repo"
								? { ...found.source, branch }
								: found.source,
					})),
				);
				yield* startDeployment(
					serviceId,
					service.deployment === null ? null : service.deployment.commit,
				);
				return { hasChanged: true };
			}),
			References: ({ serviceId }) =>
				watch(({ projects }) =>
					projects
						.filter(({ services }) =>
							services.some(({ id }) => id === serviceId),
						)
						.flatMap(({ services }) => services)
						.filter(({ id }) => id !== serviceId)
						.toSorted(
							(a, b) =>
								Number(b.kind === "database") - Number(a.kind === "database"),
						)
						.flatMap((service) =>
							getOfferedNames(service).map((variable) => ({
								service: service.name,
								variable,
								reference: `\${{${service.name}.${variable}}}`,
							})),
						),
				),
			Suggestions: ({ serviceId }) =>
				watch(({ suggestions, variables }) => {
					const saved = parseDemoVariables(variables.get(serviceId) ?? "");
					return (suggestions.get(serviceId) ?? [])
						.filter(({ name }) =>
							saved.every((variable) => variable.name !== name),
						)
						.map((suggestion) => ({
							...suggestion,
							url: "https://github.com/foliumhq/foliumhq",
						}));
				}),
			ConnectDatabase: Effect.fnUntraced(function* ({ serviceId, databaseId }) {
				const { service, project } = yield* findService(serviceId);
				const { service: database } = yield* findService(databaseId);
				if (database.source._tag !== "Database") {
					return yield* new NotFound({ entity: "service", id: databaseId });
				}
				const name = databaseVariables[database.source.engine];
				const line = `${name}=\${{${database.name}.${name}}}`;
				yield* SubscriptionRef.update(state, (current) => {
					const saved = current.variables.get(serviceId);
					const variables = saved ? `${saved}\n${line}` : line;
					return withProject(
						{
							...current,
							variables: new Map(current.variables).set(serviceId, variables),
						},
						project.id,
						({ connections, ...rest }) => ({
							...rest,
							connections: [
								...connections,
								{ from: serviceId, to: databaseId },
							],
						}),
					);
				});
				yield* startDeployment(
					serviceId,
					service.deployment === null ? null : service.deployment.commit,
				);
				return { hasChanged: true, redeployedIds: [serviceId] };
			}),
			Variables: ({ serviceId }) =>
				watch(({ variables }) => variables.get(serviceId) ?? ""),
			VariableList: ({ serviceId }) =>
				watch(({ variables }) => variables.get(serviceId) ?? "").pipe(
					Stream.map(parseDemoVariables),
				),
			SetVariables: ({ serviceId, variables }) =>
				saveVariables(serviceId, () => variables),
			EditVariables: ({ serviceId, set, remove }) =>
				saveVariables(serviceId, (saved) =>
					editDemoVariables(saved, set, remove),
				),
			MoveService: Effect.fnUntraced(function* ({ serviceId, position }) {
				yield* findService(serviceId);
				yield* SubscriptionRef.update(state, (current) =>
					withService(current, serviceId, (service) => ({
						...service,
						position,
					})),
				);
			}),
			Redeploy: ({ serviceId }) => redeploy(serviceId),
			CancelDeployment: Effect.fnUntraced(function* ({ deploymentId }) {
				const { projects } = yield* SubscriptionRef.get(state);
				const service = projects
					.flatMap(({ services }) => services)
					.find(({ deployment }) => deployment?.id === deploymentId);
				if (service === undefined) {
					return yield* new NotFound({
						entity: "deployment",
						id: deploymentId,
					});
				}
				yield* FiberMap.remove(fibers, service.id);
				yield* SubscriptionRef.update(state, (current) =>
					withDeployment(current, service.id, (deployment) => ({
						...deployment,
						status: "cancelled",
					})),
				);
			}),
			CreateServer: Effect.fnUntraced(function* ({ organizationId, provider }) {
				const { servers } = yield* SubscriptionRef.get(state);
				const count = servers.filter(
					(server) => server.organizationId === organizationId,
				).length;
				const id = `fra-${count + 1}`;
				yield* SubscriptionRef.update(state, (current) => ({
					...current,
					servers: [
						...current.servers,
						{
							id,
							organizationId,
							name: id,
							provider,
							location: "Frankfurt",
							specs: "1 vCPU · 1 GB",
							status: "creating" as const,
							freePercent: 92,
							error: null,
						},
					],
				}));
				yield* FiberMap.run(fibers, id, connectServer(id));
				return { authorizeUrl: null };
			}),
			CreateInstallCommand: () =>
				Effect.succeed({
					command: "curl -fsSL foliumhq.com/install | sh -s -- 7Kq2-mXv9",
					hasRoom: true,
				}),
			RenameServer: Effect.fnUntraced(function* ({ serverId, name }) {
				yield* Effect.sleep("300 millis");
				const { servers } = yield* SubscriptionRef.get(state);
				const server = servers.find(({ id }) => id === serverId);
				if (server === undefined) {
					return yield* new NotFound({ entity: "server", id: serverId });
				}
				const { organizationId } = server;
				const isTaken = servers.some(
					(other) =>
						other.organizationId === organizationId &&
						other.id !== serverId &&
						other.name === name,
				);
				if (isTaken) {
					return yield* new Unavailable({
						message: `You already have a server called ${name}`,
					});
				}
				yield* SubscriptionRef.update(state, (current) =>
					withServerName(current, server, name),
				);
			}),
			AddDomain: Effect.fnUntraced(function* ({ serviceId, name }) {
				yield* findService(serviceId);
				const domainId = `${serviceId}-${name}`;
				yield* SubscriptionRef.update(state, (current) =>
					withService(current, serviceId, (service) => ({
						...service,
						domains: [
							...service.domains,
							{
								id: domainId,
								name,
								isFolium: false,
								status: "waiting-dns",
								dnsHost: "cloudflare",
								records: [
									{ type: "A", name: "@", value: "203.0.113.24" },
									{ type: "A", name: "www", value: "203.0.113.24" },
								],
								error: null,
							},
						],
					})),
				);
				return { domainId };
			}),
			SetVolume: Effect.fnUntraced(function* ({ serviceId, volume }) {
				yield* SubscriptionRef.update(state, (current) =>
					withService(current, serviceId, (service) => ({
						...service,
						volume,
					})),
				);
				if (volume.isFile) {
					const name = volume.path.slice(volume.path.lastIndexOf("/") + 1);
					yield* changeFiles(serviceId, (files) =>
						files.has(name)
							? files
							: new Map(files).set(name, new Uint8Array()),
					);
				}
				yield* redeploy(serviceId);
				return { hasChanged: true };
			}),
			DeleteVolume: Effect.fnUntraced(function* ({ serviceId }) {
				yield* SubscriptionRef.update(state, (current) =>
					withService(current, serviceId, (service) => ({
						...service,
						volume: null,
					})),
				);
				yield* changeFiles(serviceId, () => new Map());
				yield* redeploy(serviceId);
			}),
			Files: Effect.fnUntraced(function* ({ serviceId, folders }) {
				const { files } = yield* SubscriptionRef.get(state);
				return listDemoFiles(files.get(serviceId) ?? new Map(), folders);
			}),
			ReadFile: Effect.fnUntraced(function* ({ serviceId, path }) {
				const { files } = yield* SubscriptionRef.get(state);
				return files.get(serviceId)?.get(path) ?? new Uint8Array();
			}),
			SaveFile: Effect.fnUntraced(function* ({
				serviceId,
				path,
				content,
				isRedeploying,
			}) {
				yield* changeFiles(serviceId, (files) =>
					new Map(files).set(path, content),
				);
				if (isRedeploying) yield* redeploy(serviceId);
			}),
			DeleteFile: ({ serviceId, path }) =>
				changeFiles(
					serviceId,
					(files) => new Map([...files].filter(([other]) => other !== path)),
				),
			OpenPort: Effect.fnUntraced(function* ({ serviceId, protocol, port }) {
				yield* findService(serviceId);
				const portId = `${serviceId}-${protocol}-${port}`;
				yield* SubscriptionRef.update(state, (current) =>
					withService(current, serviceId, (service) => ({
						...service,
						publicPorts: [
							...service.publicPorts.filter(({ id }) => id !== portId),
							{
								id: portId,
								protocol,
								port,
								address: `relay.folium.run:${20_417 + service.publicPorts.length}`,
							},
						],
					})),
				);
				return { portId };
			}),
			ClosePort: ({ portId }) =>
				SubscriptionRef.update(state, (current) => ({
					...current,
					projects: current.projects.map((project) => ({
						...project,
						services: project.services.map((service) => ({
							...service,
							publicPorts: service.publicPorts.filter(
								({ id }) => id !== portId,
							),
						})),
					})),
				})),
			ConnectDnsHost: ({ domainId }) =>
				FiberMap.run(fibers, domainId, issueCertificate(domainId)).pipe(
					Effect.as({ authorizeUrl: null }),
				),
			RemoveImport: ({ importId }) =>
				SubscriptionRef.update(state, (current) => ({
					...current,
					projects: current.projects.map((project) => ({
						...project,
						imports: project.imports.filter(({ id }) => id !== importId),
					})),
				})),
			DeletedServices: ({ projectId }) =>
				watch(({ deletedServices }) =>
					deletedServices
						.filter((entry) => entry.projectId === projectId)
						.map(({ service, purgeAt }) => ({
							...service,
							hasVolume: service.volume !== null,
							purgeAt,
						})),
				),
			DeleteService: Effect.fnUntraced(function* ({ serviceId }) {
				yield* findService(serviceId);
				yield* FiberMap.remove(fibers, serviceId);
				const purgeAt = yield* inSevenDays;
				yield* SubscriptionRef.update(state, (current) =>
					withoutServices(current, [serviceId], purgeAt),
				);
			}),
			RestoreService: Effect.fnUntraced(function* ({ serviceId }) {
				yield* restoreServices([serviceId]);
				const { service } = yield* findService(serviceId);
				return { name: service.name };
			}),
			PurgeService: ({ serviceId }) =>
				SubscriptionRef.update(state, (current) => ({
					...current,
					deletedServices: current.deletedServices.filter(
						({ service }) => service.id !== serviceId,
					),
				})),
			ServerServices: ({ serverId }) =>
				watch(({ projects }) =>
					projects.flatMap((project) =>
						project.services
							.filter(isOnServer(serverId))
							.map(({ id, name, kind, volume }) => ({
								id,
								name,
								kind,
								project: project.name,
								outcome:
									volume !== null ? ("deleted" as const) : ("moves" as const),
							})),
					),
				),
			ServerLinks: () => Stream.succeed([]),
			ConnectServers: () => Effect.void,
			RefusedServers: () => Stream.succeed([]),
			DeletedServers: ({ organizationId }) =>
				watch(({ deletedServers }) =>
					deletedServers
						.filter(({ server }) => server.organizationId === organizationId)
						.map(({ server, purgeAt }) => ({ ...server, purgeAt })),
				),
			DeleteServer: Effect.fnUntraced(function* ({ serverId }) {
				const purgeAt = yield* inSevenDays;
				const { projects } = yield* SubscriptionRef.get(state);
				const hosted = projects
					.flatMap(({ services }) => services)
					.filter(isOnServer(serverId));
				const pinned = hosted.filter(({ volume }) => volume !== null);
				const apps = hosted.filter(({ volume }) => volume === null);
				yield* SubscriptionRef.update(state, (current) => {
					const next = withoutServices(
						current,
						pinned.map(({ id }) => id),
						purgeAt,
					);
					return {
						...next,
						servers: next.servers.filter(({ id }) => id !== serverId),
						deletedServers: [
							...next.deletedServers,
							...next.servers
								.filter(({ id }) => id === serverId)
								.map((server) => ({ server, purgeAt })),
						],
					};
				});
				for (const { id, deployment } of apps) {
					yield* SubscriptionRef.update(state, (current) =>
						withService(current, id, (service) => ({
							...service,
							placement: { isAutomatic: true, serverIds: [] },
						})),
					);
					yield* startDeployment(id, deployment?.commit ?? null);
				}
			}),
			RestoreServer: Effect.fnUntraced(function* ({ serverId }) {
				const { deletedServices } = yield* SubscriptionRef.get(state);
				yield* SubscriptionRef.update(state, (current) => ({
					...current,
					servers: [
						...current.servers,
						...current.deletedServers
							.filter(({ server }) => server.id === serverId)
							.map(({ server }) => server),
					],
					deletedServers: current.deletedServers.filter(
						({ server }) => server.id !== serverId,
					),
				}));
				yield* restoreServices(
					deletedServices
						.filter(({ service }) => isOnServer(serverId)(service))
						.map(({ service }) => service.id),
				);
			}),
			PurgeServer: ({ serverId }) =>
				SubscriptionRef.update(state, (current) => ({
					...current,
					deletedServers: current.deletedServers.filter(
						({ server }) => server.id !== serverId,
					),
					deletedServices: current.deletedServices.filter(
						({ service }) => !isOnServer(serverId)(service),
					),
				})),
			RemoveDomain: ({ domainId }) =>
				SubscriptionRef.update(state, (current) => ({
					...current,
					projects: current.projects.map((project) => ({
						...project,
						services: project.services.map((service) => ({
							...service,
							domains: service.domains.filter(({ id }) => id !== domainId),
						})),
					})),
				})),
		});
	}),
);

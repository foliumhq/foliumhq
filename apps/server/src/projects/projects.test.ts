import { afterAll, beforeAll, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { BunServices } from "@effect/platform-bun";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { DeploymentsRpc } from "@foliumhq/api/deployment";
import { ProjectsRpc } from "@foliumhq/api/project";
import { SessionRpc } from "@foliumhq/api/session";
import { VolumesRpc } from "@foliumhq/api/volume";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { and, desc, eq } from "drizzle-orm";
import { ConfigProvider, Effect, Layer, Option, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { BuildCache } from "../builds/build-cache";
import { BuildImageLive } from "../builds/build-image-live";
import { Builder } from "../builds/builder";
import { ImageBucket } from "../builds/image-bucket";
import { removeCache } from "../builds/remove-cache";
import { saveCache } from "../builds/save-cache";
import { findDesired } from "../daemon/find-desired";
import { members, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { DeploymentsLive } from "../deployments/deployments-live";
import { pending } from "../deployments/phase";
import { GitHub } from "../repos/github";
import { readRepo } from "../repos/read-repo";
import { SessionLive } from "../session/session-live";
import { scanVariables } from "../suggestions/scan-variables";
import { VolumeFiles } from "../volumes/volume-files";
import { VolumesLive } from "../volumes/volumes-live";
import { ProjectsLive } from "./projects-live";

const postgres = makeTestPostgres();

beforeAll(() => Effect.runPromise(postgres.start), 120_000);

afterAll(() => Effect.runPromise(postgres.stop));

const Config = Layer.unwrap(
	Effect.sync(() =>
		ConfigProvider.layer(
			ConfigProvider.fromUnknown({
				DATABASE_URL: postgres.getUrl(),
				PUBLIC_URL: "http://localhost:3002",
				AUTH_SECRET: "test",
				IMAGES_PATH: tmpdir(),
				BOAT_API_KEY: "test",
				BUILD_EMAILS: "ivan",
			}),
		),
	),
);

const built: Array<Readonly<Record<string, string>>> = [];

const Workers = Layer.mergeAll(
	BuildImageLive.pipe(
		Layer.provide([
			Layer.succeed(Builder, {
				start: ({ variables }) =>
					Effect.sync(() => {
						built.push(variables);
						return { sandboxId: "test", processId: 1, startedAt: 0 };
					}),
				finish: () => Effect.succeed({ port: null, savesCache: false }),
				startSaving: () => Effect.succeed(1),
				finishSaving: () => Effect.undefined,
				deleteMachine: () => Effect.void,
			}),
			Layer.mock(GitHub, {
				readHead: ({ repo, branch }) =>
					Effect.succeed({
						repo,
						repoId: 1,
						commit: { sha: "newest", message: "", branch },
						deploysOnPush: false,
						cloneToken: Option.none(),
					}),
			}),
			BunServices.layer,
			BuildCache.layer,
			ImageBucket.layer,
			saveCache.toLayer({
				run: () => Effect.never,
				onFailure: () => Effect.void,
			}),
			scanVariables.toLayer({
				run: () => Effect.never,
				onFailure: () => Effect.void,
			}),
		]),
	),
	readRepo.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	removeCache.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
);
const Server = Layer.mergeAll(
	SessionLive,
	ProjectsLive,
	DeploymentsLive,
	VolumesLive,
).pipe(
	Layer.provide(VolumeFiles.layer),
	Layer.provide(Workers),
	Layer.provideMerge(Database),
	Layer.provide(Config),
);

const signIn = Effect.fn(function* (id: string) {
	const live = yield* Live;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db
				.insert(users)
				.values({ id, name: id, email: id, emailVerified: true });
			yield* createWorkspace(id);
		}),
	);
	const client = yield* RpcTest.makeClient(
		SessionRpc.merge(ProjectsRpc, DeploymentsRpc, VolumesRpc),
	).pipe(
		Effect.provideService(Auth, (effect) =>
			Effect.provideService(effect, CurrentUser, { id, isAgent: false }),
		),
	);
	const [session] = yield* client
		.Session({})
		.pipe(Stream.take(1), Stream.runCollect);
	return { client, projectId: session?.openProjectId ?? "" };
});

const saveServer = Effect.fn(function* (
	userId: string,
	id: string,
	freePercent: number,
) {
	const live = yield* Live;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			const [member] = yield* db
				.select()
				.from(members)
				.where(eq(members.userId, userId));
			const { organizationId = "" } = member ?? {};
			yield* db.insert(servers).values({
				id,
				organizationId,
				name: id,
				status: "online",
				freePercent,
				credentialHash: id,
			});
		}),
	);
});

test(
	"a user cannot read or change another organization's project",
	() =>
		Effect.gen(function* () {
			const ana = yield* signIn("ana");
			const bob = yield* signIn("bob");
			const { projectId } = ana;
			yield* ana.client.AddImage({ projectId, image: "nginx" });
			const [project] = yield* ana.client
				.Project({ projectId })
				.pipe(Stream.take(1), Stream.runCollect);
			const serviceId = project?.services[0]?.id ?? "";
			expect(project?.services).toHaveLength(1);
			yield* saveServer("ana", "anas", 50);
			const bobsService = yield* bob.client.AddImage({
				projectId: bob.projectId,
				image: "nginx",
			});

			const errors = [
				yield* Effect.flip(Stream.runHead(bob.client.Project({ projectId }))),
				yield* Effect.flip(
					Stream.runHead(bob.client.Deployments({ serviceId })),
				),
				yield* Effect.flip(bob.client.AddImage({ projectId, image: "nginx" })),
				yield* Effect.flip(
					bob.client.MoveService({
						serviceId,
						position: { column: 1, row: 1 },
					}),
				),
				yield* Effect.flip(
					bob.client.RenameProject({ projectId, name: "mine" }),
				),
				yield* Effect.flip(bob.client.DeleteProject({ projectId })),
				yield* Effect.flip(
					bob.client.SetPlacement({
						serviceId: bobsService.serviceId,
						placement: { isAutomatic: false, serverIds: ["anas"] },
					}),
				),
			];
			expect(errors.map(({ _tag }) => _tag)).toEqual([
				"NotFound",
				"NotFound",
				"NotFound",
				"NotFound",
				"NotFound",
				"NotFound",
				"NotFound",
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a database stays on the server that has its data",
	() =>
		Effect.gen(function* () {
			const { client, projectId } = yield* signIn("carol");
			const getService = Effect.gen(function* () {
				const [project] = yield* client
					.Project({ projectId })
					.pipe(Stream.take(1), Stream.runCollect);
				const service = project?.services[0];
				return {
					serviceId: service?.id ?? "",
					serverIds: service?.placement.serverIds,
					where: service?.deployment?.deploy.where,
				};
			});

			yield* saveServer("carol", "first", 50);
			yield* client.AddDatabase({ projectId, engine: "postgres" });
			const { serviceId } = yield* getService;
			yield* saveServer("carol", "emptier", 90);
			yield* client.Redeploy({ serviceId });
			const placed = { serviceId, serverIds: ["first"], where: "first" };
			expect(yield* getService).toEqual(placed);

			yield* client.SetPlacement({
				serviceId,
				placement: { isAutomatic: true, serverIds: [] },
			});
			expect(yield* getService).toEqual(placed);
			const error = yield* Effect.flip(
				client.SetPlacement({
					serviceId,
					placement: { isAutomatic: false, serverIds: ["emptier"] },
				}),
			);
			expect(error._tag).toBe("Unavailable");
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a dropped card keeps its exact place",
	() =>
		Effect.gen(function* () {
			const { client, projectId } = yield* signIn("dave");
			const readService = client.Project({ projectId }).pipe(
				Stream.take(1),
				Stream.runCollect,
				Effect.map(([project]) => project?.services[0]),
			);
			yield* client.AddImage({ projectId, image: "nginx" });
			const added = yield* readService;
			const position = { column: 0.198, row: 1.503 };
			yield* client.MoveService({ serviceId: added?.id ?? "", position });
			const moved = yield* readService;
			expect(moved?.position).toEqual(position);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"an app is told to listen on the port Folium checks",
	() =>
		Effect.gen(function* () {
			const { projectId } = yield* signIn("erin");
			const live = yield* Live;
			const id = "exposed-8080-before";
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					const [member] = yield* db
						.select()
						.from(members)
						.where(eq(members.userId, "erin"));
					yield* db.insert(servers).values({
						id,
						organizationId: member?.organizationId ?? "",
						name: id,
						status: "online",
						credentialHash: id,
					});
					yield* db.insert(services).values({
						id,
						projectId,
						name: id,
						kind: "api",
						source: {
							_tag: "Repo",
							repo: "erin/app",
							branch: "main",
							directory: "",
							summary: "",
						},
						port: 8080,
						environment: { PORT: "3000" },
						column: 0,
						row: 0,
					});
					yield* db.insert(deployments).values({
						serviceId: id,
						serverId: id,
						image: "app",
						build: pending,
						deploy: pending,
						start: pending,
					});
				}),
			);
			const desired = yield* live.read(findDesired(id));
			expect(desired?.workloads).toMatchObject([
				{ port: 8080, environment: { PORT: "8080" } },
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a deleted project stops its apps",
	() =>
		Effect.gen(function* () {
			const { client, projectId } = yield* signIn("frank");
			const live = yield* Live;
			const id = "runs-the-deleted-project";
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					const [member] = yield* db
						.select()
						.from(members)
						.where(eq(members.userId, "frank"));
					yield* db.insert(servers).values({
						id,
						organizationId: member?.organizationId ?? "",
						name: id,
						status: "online",
						credentialHash: id,
					});
				}),
			);
			yield* client.AddDatabase({ projectId, engine: "postgres" });
			const before = yield* live.read(findDesired(id));
			expect(before?.workloads).toHaveLength(1);

			yield* client.DeleteProject({ projectId });
			const after = yield* live.read(findDesired(id));
			expect(after?.workloads).toEqual([]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a repo that can’t be deployed leaves no project behind",
	() =>
		Effect.gen(function* () {
			const { client } = yield* signIn("grace");
			const readOrganization = client.Session({}).pipe(
				Stream.take(1),
				Stream.runCollect,
				Effect.map(([session]) => session?.organizations[0]),
			);
			const before = yield* readOrganization;
			const error = yield* Effect.flip(
				client.CreateProject({
					organizationId: before?.id ?? "",
					start: { _tag: "Repo", repo: "grace/app" },
				}),
			);
			expect(error._tag).toBe("Unavailable");
			expect(yield* readOrganization).toEqual(before);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"an app connected to a database gets its address, on its server, without new code",
	() =>
		Effect.gen(function* () {
			const { client, projectId } = yield* signIn("ivan");
			const other = yield* signIn("judy");
			const live = yield* Live;
			const released = { sha: "released", message: "", branch: "main" };
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					const [member] = yield* db
						.select()
						.from(members)
						.where(eq(members.userId, "ivan"));
					const { organizationId = "" } = member ?? {};
					yield* db.insert(servers).values(
						[90, 10].map((freePercent) => ({
							id: `ivan-${freePercent}`,
							organizationId,
							name: `ivan-${freePercent}`,
							status: "online" as const,
							freePercent,
							credentialHash: `ivan-${freePercent}`,
						})),
					);
					yield* db.insert(services).values({
						id: "ivan-api",
						projectId,
						name: "api",
						kind: "api",
						source: {
							_tag: "Repo",
							repo: "ivan/api",
							branch: "main",
							directory: "",
							summary: "",
						},
						plan: {
							buildCommand: null,
							startCommand: null,
							outputDirectory: null,
						},
						serverIds: ["ivan-90"],
						port: 3000,
						column: 0,
						row: 0,
					});
					yield* db.insert(deployments).values({
						serviceId: "ivan-api",
						serverId: "ivan-90",
						image: "api",
						status: "live",
						commit: released,
						build: pending,
						deploy: pending,
						start: pending,
					});
				}),
			);
			const { serviceId: databaseId } = yield* client.AddDatabase({
				projectId,
				engine: "postgres",
			});
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db
						.update(services)
						.set({ serverIds: ["ivan-10"] })
						.where(eq(services.id, databaseId));
					yield* db
						.update(deployments)
						.set({ status: "live", serverId: "ivan-10" })
						.where(eq(deployments.serviceId, databaseId));
				}),
			);

			const serviceId = "ivan-api";
			const { serviceId: webId } = yield* client.AddImage({
				projectId,
				image: "web",
			});
			yield* client.SetVariables({
				serviceId: webId,
				variables: `API=\${{api.PRIVATE_HOST}}`,
			});
			const placeWeb = (isAutomatic: boolean) =>
				client.SetPlacement({
					serviceId: webId,
					placement: { isAutomatic, serverIds: ["ivan-90"] },
				});
			yield* placeWeb(false);
			const stranded = yield* Effect.flip(
				client.ConnectDatabase({ serviceId, databaseId }),
			);
			expect(stranded).toMatchObject({
				message:
					"This would move api to another server. web uses api, which is on ivan-10. Folium keeps services that use each other on one server, so web has to run on ivan-10 too",
			});
			yield* placeWeb(true);
			yield* client.ConnectDatabase({ serviceId, databaseId });
			const api = yield* client.Project({ projectId }).pipe(
				Stream.map(({ services }) =>
					services.find(({ id }) => id === serviceId),
				),
				Stream.filter(
					(service) => service?.deployment?.build.status === "done",
				),
				Stream.runHead,
				Effect.flatMap(Effect.fromOption),
			);
			expect(api?.deployment?.commit).toEqual(released);
			expect(api?.placement.serverIds).toEqual(["ivan-10"]);
			const desired = yield* live.read(findDesired("ivan-10"));
			const [environment] = (desired?.workloads ?? []).flatMap((workload) =>
				workload.serviceId === serviceId ? [workload.environment] : [],
			);
			expect(environment?.DATABASE_URL).toMatch(
				/^postgresql:\/\/postgres:\w{48}@postgres:5432\/postgres\?sslmode=disable$/,
			);

			expect(built).toEqual([
				{ DATABASE_URL: environment?.DATABASE_URL ?? "" },
			]);

			const saveOnLive = Effect.fnUntraced(function* (settings: {
				startCommand: string | null;
				healthPath: string | null;
			}) {
				yield* live.mutation(
					Effect.gen(function* () {
						const db = yield* Writer;
						yield* db
							.update(deployments)
							.set({ status: "live" })
							.where(
								and(
									eq(deployments.serviceId, serviceId),
									eq(deployments.status, "running"),
								),
							);
					}),
				);
				yield* client.SetSettings({ serviceId, settings });
				const [latest] = yield* live.mutation(
					Effect.gen(function* () {
						const db = yield* Writer;
						return yield* db
							.select()
							.from(deployments)
							.where(eq(deployments.serviceId, serviceId))
							.orderBy(desc(deployments.createdAt))
							.limit(1);
					}),
				);
				return latest?.build.status;
			});
			const healthPath = "/health";
			expect(yield* saveOnLive({ startCommand: null, healthPath })).toBe(
				"done",
			);
			expect(
				yield* saveOnLive({ startCommand: "node api.js", healthPath }),
			).toBe("running");

			const moved = yield* Effect.flip(
				client.SetPlacement({
					serviceId,
					placement: { isAutomatic: false, serverIds: ["ivan-90"] },
				}),
			);
			expect(moved).toMatchObject({
				message:
					"api uses postgres, which is on ivan-10. Folium keeps services that use each other on one server, so api has to run on ivan-10 too",
			});

			const { serviceId: outsideId } = yield* other.client.AddImage({
				projectId: other.projectId,
				image: "nginx",
			});
			const stolen = yield* Effect.flip(
				other.client.SetVariables({
					serviceId: outsideId,
					variables: `A=\${{postgres.DATABASE_URL}}`,
				}),
			);
			expect(stolen).toMatchObject({
				message: `nginx.A uses \${{postgres.DATABASE_URL}}, but this project has no service called postgres`,
			});
			const foreign = yield* Effect.flip(
				other.client.ConnectDatabase({ serviceId: outsideId, databaseId }),
			);
			expect(foreign._tag).toBe("NotFound");
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"apps that use each other move together, and survive their server dying",
	() =>
		Effect.gen(function* () {
			const { client, projectId } = yield* signIn("heidi");
			const live = yield* Live;
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					const [member] = yield* db
						.select()
						.from(members)
						.where(eq(members.userId, "heidi"));
					yield* db.insert(servers).values(
						["heidi-1", "heidi-2"].map((id) => ({
							id,
							organizationId: member?.organizationId ?? "",
							name: id,
							status: "online" as const,
							credentialHash: id,
						})),
					);
				}),
			);
			const add = (image: string) =>
				Effect.map(
					client.AddImage({ projectId, image }),
					({ serviceId }) => serviceId,
				);
			const web = yield* add("web");
			const api = yield* add("api");
			const getPlaces = client.Project({ projectId }).pipe(
				Stream.runHead,
				Effect.flatMap(Effect.fromOption),
				Effect.map((project) =>
					project.services.map(({ deployment }) => [
						deployment?.status,
						deployment?.deploy.where,
					]),
				),
			);
			yield* client.SetVariables({
				serviceId: web,
				variables: `API=\${{api.PRIVATE_HOST}}`,
			});
			yield* client.SetVariables({
				serviceId: api,
				variables: `WEB=\${{web.PRIVATE_HOST}}`,
			});

			for (const id of ["heidi-1", "heidi-2"]) {
				yield* client.SetPlacement({
					serviceId: web,
					placement: { isAutomatic: false, serverIds: [id] },
				});
				expect(yield* getPlaces).toEqual([
					["running", id],
					["running", id],
				]);
			}

			yield* client.SetPlacement({
				serviceId: web,
				placement: { isAutomatic: true, serverIds: ["heidi-2"] },
			});
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db
						.update(servers)
						.set({ status: "offline" })
						.where(eq(servers.id, "heidi-2"));
				}),
			);
			yield* client.Redeploy({ serviceId: web });
			yield* client.Redeploy({ serviceId: api });
			expect(yield* getPlaces).toEqual([
				["running", "heidi-1"],
				["running", "heidi-1"],
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a deleted volume loses its files, unless the service gets one again first",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const { client, projectId } = yield* signIn("vera");
			yield* saveServer("vera", "veras", 50);
			const { serviceId } = yield* client.AddImage({
				projectId,
				image: "nginx",
			});
			const volume = { path: "/data", isFile: false };
			const findRemoved = live
				.read(findDesired("veras"))
				.pipe(Effect.map((desired) => desired?.removedVolumes));

			yield* client.SetVolume({ serviceId, volume });
			yield* client.DeleteVolume({ serviceId });
			expect(yield* findRemoved).toEqual([serviceId]);

			yield* client.SetVolume({ serviceId, volume });
			expect(yield* findRemoved).toEqual([]);
		}).pipe(Effect.scoped, Effect.provide(Server), Effect.runPromise),
	30_000,
);

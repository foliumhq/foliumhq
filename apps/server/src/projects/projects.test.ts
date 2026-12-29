import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { DeploymentsRpc } from "@foliumhq/api/deployment";
import { ProjectsRpc } from "@foliumhq/api/project";
import { SessionRpc } from "@foliumhq/api/session";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { eq } from "drizzle-orm";
import { ConfigProvider, Effect, Layer, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { buildImage } from "../builds/build-image";
import { findDesired } from "../daemon/find-desired";
import { members, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers } from "../db/deploy-tables";
import { services } from "../db/project-tables";
import { DeploymentsLive } from "../deployments/deployments-live";
import { pending } from "../deployments/phase";
import { readRepo } from "../repos/read-repo";
import { SessionLive } from "../session/session-live";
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
			}),
		),
	),
);

const Workers = Layer.mergeAll(
	buildImage.toLayer({
		run: () => Effect.succeed({ port: null }),
		onFailure: () => Effect.void,
	}),
	readRepo.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
);
const Server = Layer.mergeAll(SessionLive, ProjectsLive, DeploymentsLive).pipe(
	Layer.provide(Workers),
	Layer.provideMerge(Database),
	Layer.provide(Config),
);

const signIn = Effect.fn(function* (id: string) {
	const live = yield* Live;
	yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db.insert(users).values({ id, name: id, email: id });
			yield* createWorkspace(id);
		}),
	);
	const client = yield* RpcTest.makeClient(
		SessionRpc.merge(ProjectsRpc, DeploymentsRpc),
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

			const errors = [
				yield* Effect.flip(Stream.runHead(bob.client.Project({ projectId }))),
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
			];
			expect(errors.map(({ _tag }) => _tag)).toEqual([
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
			const live = yield* Live;
			const saveServer = (id: string, freePercent: number) =>
				live.mutation(
					Effect.gen(function* () {
						const db = yield* Writer;
						const [member] = yield* db
							.select()
							.from(members)
							.where(eq(members.userId, "carol"));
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

			yield* saveServer("first", 50);
			yield* client.AddDatabase({ projectId, engine: "postgres" });
			const { serviceId } = yield* getService;
			yield* saveServer("emptier", 90);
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

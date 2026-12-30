import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { ProjectsRpc } from "@foliumhq/api/project";
import { ServersRpc } from "@foliumhq/api/server";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { eq, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Layer, Schedule, Stream } from "effect";
import {
	HttpClient,
	type HttpClientRequest,
	HttpClientResponse,
} from "effect/http";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { buildImage } from "../builds/build-image";
import { findDesired } from "../daemon/find-desired";
import { handleReport } from "../daemon/handle-report";
import { hashToken } from "../daemon/hash-token";
import { registerServer } from "../daemon/register-server";
import { members, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, installTokens, servers } from "../db/deploy-tables";
import { domains, tunnels } from "../db/domain-tables";
import { projects, services } from "../db/project-tables";
import { pending } from "../deployments/phase";
import { Cloudflare } from "../domains/cloudflare";
import { publishDomain } from "../domains/publish-domain";
import { createHostedDatabase } from "../hosting/create-hosted-database";
import { ProjectsLive } from "../projects/projects-live";
import { readRepo } from "../repos/read-repo";
import { checkHostname } from "../servers/check-hostname";
import { ServersLive } from "../servers/servers-live";
import { purgeDeleted } from "./purge-deleted";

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
				APPS_DOMAIN: "folium.run",
				CLOUDFLARE_API_TOKEN: "test",
			}),
		),
	),
);

const zone = { isDown: false, records: new Map<string, string>() };

const answer = ({ method, url }: HttpClientRequest.HttpClientRequest) => {
	const { pathname, searchParams } = new URL(url);
	const recordId = pathname.split("/dns_records/")[1];
	if (method === "DELETE" && recordId !== undefined) {
		zone.records.delete(recordId);
	}
	if (pathname.endsWith("/zones")) {
		return [{ id: "zone", account: { id: "account" } }];
	}
	if (!pathname.endsWith("/dns_records")) return [];
	return [...zone.records]
		.map(([id, content]) => ({ id, content }))
		.filter(
			({ id, content }) =>
				id === searchParams.get("name") ||
				content === searchParams.get("content"),
		);
};

const Http = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) =>
		Effect.succeed(
			HttpClientResponse.fromWeb(
				request,
				zone.isDown
					? new Response(null, { status: 400 })
					: Response.json({ result: answer(request) }),
			),
		),
	),
);

const builders: Array<string | null | undefined> = [];

const Workers = Layer.mergeAll(
	buildImage.toLayer({
		run: ({ userId }) =>
			Effect.andThen(
				Effect.sync(() => builders.push(userId)),
				Effect.never,
			),
		onFailure: () => Effect.void,
	}),
	readRepo.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	createHostedDatabase.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	publishDomain.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	checkHostname.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
);

const Server = Layer.mergeAll(
	ProjectsLive,
	ServersLive,
	Cloudflare.layer.pipe(Layer.provide(Http)),
).pipe(
	Layer.provideMerge(Workers),
	Layer.provideMerge(Database),
	Layer.provide(Config),
);

const signIn = Effect.fn(function* (id: string) {
	const live = yield* Live;
	const workspace = yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db.insert(users).values({ id, name: id, email: id });
			yield* createWorkspace(id);
			const [found] = yield* db
				.select({
					projectId: projects.id,
					organizationId: projects.organizationId,
				})
				.from(projects)
				.innerJoin(members, eq(members.organizationId, projects.organizationId))
				.where(eq(members.userId, id));
			return found ?? { projectId: "", organizationId: "" };
		}),
	);
	const connect = (isAgent: boolean) =>
		RpcTest.makeClient(ProjectsRpc.merge(ServersRpc)).pipe(
			Effect.provideService(Auth, (effect) =>
				Effect.provideService(effect, CurrentUser, { id, isAgent }),
			),
		);
	const install = (credential: string, previousCredentialHash?: string) =>
		live.mutation(
			Effect.gen(function* () {
				const db = yield* Writer;
				yield* db.insert(installTokens).values({
					tokenHash: hashToken(credential),
					organizationId: workspace.organizationId,
					expiresAt: sql`now() + interval '1 day'`,
				});
				yield* registerServer({
					token: credential,
					credential,
					hostname: credential,
					cpus: 1,
					memoryMegabytes: 1024,
					...(previousCredentialHash !== undefined && {
						previousCredentialHash,
					}),
				});
				const [server] = yield* db
					.select()
					.from(servers)
					.where(eq(servers.credentialHash, hashToken(credential)));
				const { id, credentialHash } = {
					id: "",
					credentialHash: "",
					...server,
				};
				yield* handleReport(id, { _tag: "Load", freePercent: 50 });
				return { id, credentialHash };
			}),
		);
	const person = yield* connect(false);
	const { projectId } = workspace;
	const listServices = person.Project({ projectId }).pipe(
		Stream.take(1),
		Stream.runCollect,
		Effect.map(([project]) => project?.services ?? []),
	);
	return {
		...workspace,
		person,
		agent: yield* connect(true),
		install,
		listServices,
	};
});

test(
	"a purge only removes what was deleted, and finishes after a failure",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const { person, agent, projectId, install, listServices } =
				yield* signIn("ana");
			const { id: serverId } = yield* install("ana-server");
			const readDesired = live.read(findDesired(serverId));

			const { serviceId } = yield* person.AddDatabase({
				projectId,
				engine: "postgres",
			});
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db
						.insert(tunnels)
						.values({ serverId, tunnelId: "ours", token: "token" });
					for (const name of ["shop.folium.run", "theirs.folium.run"]) {
						yield* db.insert(domains).values({
							serviceId,
							serverId,
							name,
							isFolium: true,
							status: "live",
						});
					}
				}),
			);
			zone.records.set("shop.folium.run", "ours.cfargotunnel.com");
			zone.records.set("theirs.folium.run", "203.0.113.7");

			yield* person.DeleteService({ serviceId });
			yield* purgeDeleted();
			expect(yield* readDesired).toMatchObject({
				workloads: [],
				removedVolumes: [],
			});

			const replacement = yield* person.AddDatabase({
				projectId,
				engine: "postgres",
			});
			expect(yield* person.RestoreService({ serviceId })).toEqual({
				name: "postgres-2",
			});
			expect(yield* readDesired).toMatchObject({
				workloads: [{ serviceId: replacement.serviceId }, { serviceId }],
				removedVolumes: [],
			});

			yield* person.DeleteService({ serviceId });
			const refused = yield* Effect.flip(agent.PurgeService({ serviceId }));
			expect(refused._tag).toBe("Unavailable");
			yield* person.PurgeService({ serviceId });

			zone.isDown = true;
			yield* purgeDeleted();
			expect(yield* readDesired).toMatchObject({ removedVolumes: [] });
			zone.isDown = false;
			yield* purgeDeleted();
			yield* purgeDeleted();
			expect(yield* readDesired).toMatchObject({
				workloads: [{ serviceId: replacement.serviceId }],
				removedVolumes: [serviceId],
			});
			expect([...zone.records.keys()]).toEqual(["theirs.folium.run"]);
			expect(yield* listServices).toHaveLength(1);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"a deleted server takes its databases with it, and brings them back",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const { person, projectId, install, listServices } = yield* signIn("bob");
			const { id: first } = yield* install("bob-first");
			const database = yield* person.AddDatabase({
				projectId,
				engine: "redis",
			});
			const app = yield* person.AddImage({ projectId, image: "nginx" });
			const { id: second } = yield* install("bob-second");
			const listPlaces = Effect.map(listServices, (found) =>
				found.map(({ id, placement: { serverIds } }) => [id, ...serverIds]),
			);

			const failMove = Effect.gen(function* () {
				const db = yield* Writer;
				yield* db
					.update(deployments)
					.set({ status: "live" })
					.where(eq(deployments.serviceId, app.serviceId));
				yield* db
					.update(services)
					.set({ serverIds: [second] })
					.where(eq(services.id, app.serviceId));
			});
			yield* live.mutation(failMove);
			const [listed] = yield* person
				.ServerServices({ serverId: first })
				.pipe(Stream.take(1), Stream.runCollect);
			expect(listed).toMatchObject([
				{ id: database.serviceId, outcome: "deleted" },
				{ id: app.serviceId, outcome: "moves" },
			]);

			yield* person.DeleteServer({ serverId: first });
			expect(yield* listPlaces).toEqual([[app.serviceId, second]]);
			expect(yield* live.read(findDesired(second))).toMatchObject({
				workloads: [{ serviceId: app.serviceId }],
			});
			expect(yield* live.read(findDesired(first))).toMatchObject({
				serverId: first,
				workloads: [],
				tunnelToken: null,
				mesh: { peers: [], networks: [] },
			});
			const stranded = yield* Effect.flip(
				person.RestoreService({ serviceId: database.serviceId }),
			);
			expect(stranded).toMatchObject({
				message: "Its data is on bob-first. Restore that server first",
			});

			yield* person.RestoreServer({ serverId: first });
			expect(yield* listPlaces).toEqual([
				[database.serviceId, first],
				[app.serviceId, second],
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"an app stops with the database it uses, and comes back with it",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const { person, projectId, install, listServices } = yield* signIn("eve");
			const { id: first } = yield* install("eve-first");
			yield* person.AddDatabase({ projectId, engine: "redis" });
			const { serviceId } = yield* person.AddImage({
				projectId,
				image: "nginx",
			});
			yield* person.SetVariables({
				serviceId,
				variables: `CACHE=\${{redis.REDIS_URL}}`,
			});
			yield* install("eve-second");
			const findDeployment = Effect.map(
				listServices,
				(found) => found.find(({ id }) => id === serviceId)?.deployment,
			);

			const [listed] = yield* person
				.ServerServices({ serverId: first })
				.pipe(Stream.take(1), Stream.runCollect);
			expect(listed).toMatchObject([
				{ outcome: "deleted" },
				{ outcome: "stops" },
			]);
			yield* person.DeleteServer({ serverId: first });
			expect(yield* findDeployment).toMatchObject({
				status: "failed",
				error: `nginx.CACHE uses \${{redis.REDIS_URL}}, but this project has no service called redis`,
			});

			yield* person.RestoreServer({ serverId: first });
			yield* live.mutation(
				handleReport(first, { _tag: "Load", freePercent: 50 }),
			);
			expect(yield* findDeployment).toMatchObject({
				status: "running",
				deploy: { status: "waiting", where: "redis" },
			});

			const redis = (yield* listServices).find(({ name }) => name === "redis");
			yield* person.DeleteService({ serviceId: redis?.id ?? "" });
			expect(yield* findDeployment).toMatchObject({ status: "failed" });
			yield* person.AddDatabase({ projectId, engine: "redis" });
			expect(yield* findDeployment).toMatchObject({
				status: "running",
				deploy: { status: "waiting", where: "redis" },
			});
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"installing again brings the same server and its databases back, and only in its own organization",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const carol = yield* signIn("carol");
			const dave = yield* signIn("dave");
			const { person, projectId } = carol;
			const { id: serverId, credentialHash } = yield* carol.install("carol-1");
			const { serviceId } = yield* person.AddDatabase({
				projectId,
				engine: "redis",
			});
			yield* person.DeleteServer({ serverId });

			const elsewhere = yield* dave.install("dave-1", credentialHash);
			expect(elsewhere.id).not.toBe(serverId);
			const returned = yield* carol.install("carol-2", credentialHash);
			expect(returned.id).toBe(serverId);
			expect(yield* live.read(findDesired(serverId))).toMatchObject({
				workloads: [{ serviceId }],
			});
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"an app on a deleted server is built again as whoever deployed it",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const { person, projectId, install } = yield* signIn("gina");
			const { id: serverId } = yield* install("gina-server");
			yield* live.mutation(
				Effect.gen(function* () {
					const db = yield* Writer;
					yield* db
						.insert(users)
						.values({ id: "hugo", name: "hugo", email: "hugo" });
					yield* db.insert(services).values({
						id: "gina-api",
						projectId,
						name: "api",
						kind: "api",
						source: {
							_tag: "Repo",
							repo: "gina/api",
							branch: "main",
							directory: "",
							summary: "",
						},
						plan: {
							buildCommand: null,
							startCommand: null,
							outputDirectory: null,
						},
						userId: "hugo",
						serverIds: [serverId],
						port: 3000,
						column: 0,
						row: 0,
					});
					yield* db.insert(deployments).values({
						serviceId: "gina-api",
						serverId,
						status: "live",
						commit: { sha: "live", message: "", branch: "main" },
						build: pending,
						deploy: pending,
						start: pending,
					});
				}),
			);

			yield* person.DeleteServer({ serverId });
			yield* Effect.sync(() => builders.length).pipe(
				Effect.repeat({
					until: (count) => count > 0,
					schedule: Schedule.spaced("50 millis"),
				}),
			);
			expect(builders).toEqual(["hugo"]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

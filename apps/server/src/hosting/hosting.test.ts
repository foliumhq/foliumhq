import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { DeploymentsRpc } from "@foliumhq/api/deployment";
import { ProjectsRpc } from "@foliumhq/api/project";
import { SessionRpc } from "@foliumhq/api/session";
import { Live, Reader, Writer } from "@foliumhq/live/live";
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
import type { Report } from "../daemon/protocol";
import { members, organizations, users } from "../db/auth-tables";
import { Database } from "../db/database";
import { deployments, servers, volumeRemovals } from "../db/deploy-tables";
import { hostings } from "../db/hosting-tables";
import { purgeDeleted } from "../deletion/purge-deleted";
import { DeploymentsLive } from "../deployments/deployments-live";
import { Cloudflare } from "../domains/cloudflare";
import { publishDomain } from "../domains/publish-domain";
import { ProjectsLive } from "../projects/projects-live";
import { readRepo } from "../repos/read-repo";
import { SessionLive } from "../session/session-live";
import { CreateHostedDatabaseLive } from "./create-hosted-database";
import { saveAccount } from "./host-accounts";
import { PlanetScale } from "./planet-scale";
import { settleMoves } from "./settle-moves";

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
				PLANETSCALE_CLIENT_ID: "test",
				PLANETSCALE_CLIENT_SECRET: "test",
			}),
		),
	),
);

const answer = ({ method, url }: HttpClientRequest.HttpClientRequest) => {
	const { pathname } = new URL(url);
	const database = { html_url: "https://ps.test/db", default_branch: "main" };
	if (pathname.endsWith("/organizations")) {
		return Response.json({ data: [{ name: "acme" }] });
	}
	if (method === "GET" && pathname.endsWith("/databases")) {
		return Response.json({ data: [] });
	}
	if (pathname.endsWith("/cluster-size-skus")) {
		const size = { enabled: true, metal: false };
		return Response.json([
			{ ...size, name: "PS_10", rate: 10 },
			{ ...size, name: "PS_5", rate: 5 },
		]);
	}
	if (pathname.endsWith("/roles")) {
		return Response.json({
			username: "folium.branch",
			password: "p@ss",
			access_host_url: "eu.ps.test",
			database_name: "postgres",
		});
	}
	if (pathname.includes("/branches/")) return Response.json({ ready: true });
	return method === "POST"
		? Response.json(database, { status: 201 })
		: Response.json({ message: "Not found" }, { status: 404 });
};

const Http = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) =>
		Effect.succeed(HttpClientResponse.fromWeb(request, answer(request))),
	),
);

const never = { run: () => Effect.never, onFailure: () => Effect.void };

const BuildImage = buildImage.toLayer(never);

const Server = Layer.mergeAll(SessionLive, ProjectsLive, DeploymentsLive).pipe(
	Layer.provideMerge(
		Layer.mergeAll(
			BuildImage,
			readRepo.toLayer(never),
			publishDomain.toLayer(never),
			CreateHostedDatabaseLive.pipe(Layer.provide(BuildImage)),
		),
	),
	Layer.provideMerge(Layer.mergeAll(PlanetScale.layer, Cloudflare.layer)),
	Layer.provide(Http),
	Layer.provideMerge(Database),
	Layer.provideMerge(Config),
);

const start = Effect.gen(function* () {
	const live = yield* Live;
	const organizationId = yield* live.mutation(
		Effect.gen(function* () {
			const db = yield* Writer;
			yield* db.delete(organizations);
			yield* db.delete(users);
			yield* db
				.insert(users)
				.values({ id: "ana", name: "ana", email: "ana", emailVerified: true });
			yield* createWorkspace("ana");
			const [member] = yield* db
				.select()
				.from(members)
				.where(eq(members.userId, "ana"));
			const { organizationId = "" } = member ?? {};
			yield* db.insert(servers).values({
				id: "home",
				organizationId,
				name: "home",
				status: "online",
				daemonVersion: 1,
				credentialHash: "home",
			});
			return organizationId;
		}),
	);
	const client = yield* RpcTest.makeClient(
		SessionRpc.merge(ProjectsRpc, DeploymentsRpc),
	).pipe(
		Effect.provideService(Auth, (effect) =>
			Effect.provideService(effect, CurrentUser, { id: "ana", isAgent: false }),
		),
	);
	const [session] = yield* client
		.Session({})
		.pipe(Stream.take(1), Stream.runCollect);
	const projectId = session?.openProjectId ?? "";

	const report = (message: Exclude<Report, { _tag: "AppLogs" }>) =>
		live.mutation(handleReport("home", message));
	const desired = Effect.map(live.read(findDesired("home")), (found) => ({
		workloads: found?.workloads ?? [],
		jobs: found?.jobs ?? [],
	}));
	const goLive = Effect.gen(function* () {
		const { workloads } = yield* desired;
		for (const { deploymentId, isLive } of workloads) {
			if (isLive) continue;
			yield* report({ _tag: "Progress", deploymentId, step: "starting" });
			yield* report({ _tag: "Progress", deploymentId, step: "live" });
		}
	});
	const readService = (name: string) =>
		client.Project({ projectId }).pipe(
			Stream.take(1),
			Stream.runCollect,
			Effect.map((found) =>
				found[0]?.services.find((service) => service.name === name),
			),
		);

	const { serviceId } = yield* client.AddDatabase({
		projectId,
		engine: "postgres",
	});
	yield* goLive;
	const { serviceId: appId } = yield* client.AddImage({
		projectId,
		image: "api",
	});
	yield* client.ConnectDatabase({ serviceId: appId, databaseId: serviceId });
	yield* goLive;
	const gateway = desired.pipe(
		Effect.map(({ workloads }) =>
			workloads.find(({ gateway }) => gateway !== undefined),
		),
		Effect.repeat({
			until: (found) => found !== undefined,
			schedule: Schedule.spaced("100 millis"),
		}),
		Effect.timeout("10 seconds"),
	);
	const job = gateway.pipe(
		Effect.andThen(goLive),
		Effect.andThen(desired),
		Effect.map(({ jobs: [job] }) => job),
		Effect.repeat({
			until: (job) => job !== undefined,
			schedule: Schedule.spaced("100 millis"),
		}),
		Effect.timeout("10 seconds"),
		Effect.flatMap(Effect.fromNullishOr),
	);
	return {
		live,
		client,
		organizationId,
		projectId,
		serviceId,
		appId,
		report,
		desired,
		goLive,
		readService,
		job,
	};
});

const tokens = { access_token: "a", refresh_token: "r", expires_in: 2_592_000 };

test(
	"a database moves to PlanetScale, its app follows, and the old copy goes after 7 days",
	() =>
		Effect.gen(function* () {
			const { live, client, organizationId, serviceId, ...home } = yield* start;
			const move = client.MoveDatabase({ serviceId, host: "planetscale" });
			expect(yield* move).toEqual({
				authorizeUrl: `http://localhost:3002/api/planetscale/connect?service=${serviceId}`,
			});

			yield* saveAccount(organizationId, tokens);
			expect(yield* move).toEqual({ authorizeUrl: null });
			const { id: jobId, environment } = yield* home.job;
			const { serviceId: otherId } = yield* client.AddImage({
				projectId: home.projectId,
				image: "other",
			});
			yield* home.goLive;
			expect(environment.TARGET_URL).toBe(
				"postgresql://folium.branch:p%40ss@eu.ps.test:5432/postgres?sslmode=require",
			);
			expect((yield* home.readService("postgres"))?.hosting?.status).toBe(
				"copying",
			);

			yield* home.report({ _tag: "JobDone", jobId });
			const moved = yield* home.desired;
			expect(moved.jobs).toEqual([]);
			const next = moved.workloads.find(
				(workload) => workload.serviceId === home.appId && !workload.isLive,
			);
			expect(next?.environment.DATABASE_URL).toBe(environment.TARGET_URL ?? "");

			yield* live.mutation(settleMoves());
			const isOldRunning = Effect.map(home.desired, ({ workloads }) =>
				workloads.some((workload) => workload.serviceId === serviceId),
			);
			expect(yield* isOldRunning).toBe(true);
			yield* home.goLive;
			yield* client.Redeploy({ serviceId: otherId });
			const broken = (yield* home.desired).workloads.find(
				(workload) => workload.serviceId === otherId && !workload.isLive,
			);
			yield* home.report({
				_tag: "Failed",
				deploymentId: broken?.deploymentId ?? "",
				error: "It crashed",
			});
			yield* live.mutation(settleMoves());
			expect(yield* isOldRunning).toBe(true);
			const [leaving] = (yield* home.desired).jobs;
			yield* home.report({ _tag: "JobDone", jobId: leaving?.id ?? "" });
			expect(yield* isOldRunning).toBe(false);
			expect((yield* home.readService("postgres"))?.hosting?.status).toBe(
				"live",
			);

			yield* client.Redeploy({ serviceId });
			expect(yield* isOldRunning).toBe(false);

			const findRemovals = live.read(
				Effect.flatMap(Reader, (db) => db.select().from(volumeRemovals)),
			);
			yield* purgeDeleted();
			expect(yield* findRemovals).toEqual([]);
			yield* live.mutation(
				Effect.flatMap(Writer, (db) =>
					db.update(hostings).set({ oldCopyUntil: sql`now()` }),
				),
			);
			yield* purgeDeleted();
			expect(yield* findRemovals).toEqual([{ serviceId, serverId: "home" }]);
		}).pipe(Effect.scoped, Effect.provide(Server), Effect.runPromise),
	60_000,
);

test(
	"a move that fails or is cancelled leaves the app on the old database",
	() =>
		Effect.gen(function* () {
			const { live, client, organizationId, serviceId, ...home } = yield* start;
			yield* saveAccount(organizationId, tokens);
			yield* client.MoveDatabase({ serviceId, host: "planetscale" });
			const { id: jobId, environment } = yield* home.job;
			yield* home.report({ _tag: "JobFailed", jobId, error: "No postgis" });

			const failed = (yield* home.readService("postgres"))?.hosting;
			expect(failed).toMatchObject({ status: "failed", error: "No postgis" });
			const { workloads, jobs } = yield* home.desired;
			expect(jobs).toEqual([]);
			const isGatewayKept = workloads.some(
				({ gateway, isLive }) => gateway !== undefined && isLive,
			);
			expect(isGatewayKept).toBe(true);
			const running = yield* live.read(
				Effect.flatMap(Reader, (db) =>
					db
						.select()
						.from(deployments)
						.where(eq(deployments.status, "running")),
				),
			);
			expect(running).toEqual([]);

			yield* client.MoveDatabase({ serviceId, host: "planetscale" });
			const retry = yield* home.job;
			expect(retry.environment.TARGET_URL).toBe(environment.TARGET_URL ?? "");
			expect(yield* Effect.flip(client.Redeploy({ serviceId }))).toMatchObject({
				_tag: "Unavailable",
			});
			yield* client.CancelMove({ serviceId });
			const [cancelled] = (yield* home.desired).jobs;
			expect(cancelled?.isCancelled).toBe(true);
			yield* home.report({ _tag: "JobFailed", jobId: retry.id, error: "" });
			const stopped = (yield* home.readService("postgres"))?.hosting;
			expect(stopped).toMatchObject({ status: "failed", error: null });
		}).pipe(Effect.scoped, Effect.provide(Server), Effect.runPromise),
	60_000,
);

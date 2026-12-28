import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { ProjectsRpc } from "@foliumhq/api/project";
import { SessionRpc } from "@foliumhq/api/session";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { ConfigProvider, Effect, Layer, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { buildImage } from "../builds/build-image";
import { users } from "../db/auth-tables";
import { Database } from "../db/database";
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
		run: () => Effect.void,
		onFailure: () => Effect.void,
	}),
	readRepo.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
);
const Server = Layer.mergeAll(SessionLive, ProjectsLive).pipe(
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
	const client = yield* RpcTest.makeClient(SessionRpc.merge(ProjectsRpc)).pipe(
		Effect.provideService(Auth, (effect) =>
			Effect.provideService(effect, CurrentUser, { id }),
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
			];
			expect(errors.map(({ _tag }) => _tag)).toEqual([
				"NotFound",
				"NotFound",
				"NotFound",
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

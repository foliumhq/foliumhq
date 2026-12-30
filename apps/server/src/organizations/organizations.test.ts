import { afterAll, beforeAll, expect, test } from "bun:test";
import { Auth, CurrentUser } from "@foliumhq/api/auth";
import { OrganizationsRpc } from "@foliumhq/api/organization";
import { ProjectsRpc } from "@foliumhq/api/project";
import { ServersRpc } from "@foliumhq/api/server";
import { SessionRpc } from "@foliumhq/api/session";
import { Live, Writer } from "@foliumhq/live/live";
import { makeTestPostgres } from "@foliumhq/live/test-postgres";
import { ConfigProvider, Effect, Layer, Stream } from "effect";
import { RpcTest } from "effect/rpc";
import { createWorkspace } from "../auth/create-workspace";
import { deleteCustomer } from "../billing/delete-customer";
import { buildImage } from "../builds/build-image";
import { removeCache } from "../builds/remove-cache";
import { registerServer } from "../daemon/register-server";
import { users } from "../db/auth-tables";
import { Database } from "../db/database";
import { ProjectsLive } from "../projects/projects-live";
import { readRepo } from "../repos/read-repo";
import { checkHostname } from "../servers/check-hostname";
import { ServersLive } from "../servers/servers-live";
import { SessionLive } from "../session/session-live";
import { OrganizationsLive } from "./organizations-live";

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
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	readRepo.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	removeCache.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	deleteCustomer.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
	checkHostname.toLayer({
		run: () => Effect.never,
		onFailure: () => Effect.void,
	}),
);

const Server = Layer.mergeAll(
	SessionLive,
	OrganizationsLive,
	ProjectsLive,
	ServersLive,
).pipe(
	Layer.provideMerge(Workers),
	Layer.provideMerge(Database),
	Layer.provideMerge(Config),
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
	return yield* RpcTest.makeClient(
		SessionRpc.merge(OrganizationsRpc, ProjectsRpc, ServersRpc),
	).pipe(
		Effect.provideService(Auth, (effect) =>
			Effect.provideService(effect, CurrentUser, { id, isAgent: false }),
		),
	);
});

const getToken = (link: string) => link.split("/").at(-1) ?? "";

test(
	"an invite lets one person in, and removing them ends all their access",
	() =>
		Effect.gen(function* () {
			const live = yield* Live;
			const ana = yield* signIn("ana");
			const bob = yield* signIn("bob");
			const eve = yield* signIn("eve");
			const { organizationId } = yield* ana.CreateOrganization({
				name: "Acme",
			});
			const { projectId } = yield* ana.CreateProject({
				organizationId,
				start: { _tag: "Empty", name: "shop" },
			});
			const readShop = Stream.runHead(bob.Project({ projectId }));

			const { url } = yield* ana.CreateInvite({ organizationId });
			const token = getToken(url);
			yield* ana.AcceptInvite({ token });
			yield* bob.AcceptInvite({ token });
			yield* readShop;
			expect((yield* Effect.flip(eve.AcceptInvite({ token })))._tag).toBe(
				"NotFound",
			);

			const refusals = [
				yield* Effect.flip(bob.CreateInvite({ organizationId })),
				yield* Effect.flip(bob.DeleteOrganization({ organizationId })),
				yield* Effect.flip(
					bob.SetMemberRole({ organizationId, userId: "bob", role: "owner" }),
				),
				yield* Effect.flip(bob.RemoveMember({ organizationId, userId: "ana" })),
			];
			expect(refusals.map(({ _tag }) => _tag)).toEqual([
				"Unavailable",
				"Unavailable",
				"Unavailable",
				"Unavailable",
			]);

			yield* ana.SetMemberRole({
				organizationId,
				userId: "bob",
				role: "owner",
			});
			const invite = yield* bob.CreateInvite({ organizationId });
			const { command } = yield* bob.CreateInstallCommand({ organizationId });
			yield* ana.RemoveMember({ organizationId, userId: "bob" });

			const lost = [
				yield* Effect.flip(readShop),
				yield* Effect.flip(bob.CreateInstallCommand({ organizationId })),
				yield* Effect.flip(bob.AcceptInvite({ token: getToken(invite.url) })),
				yield* Effect.flip(
					live.mutation(
						registerServer({
							token: command.split(" ").at(-1) ?? "",
							credential: "bobs",
							hostname: "bobs",
							cpus: 1,
							memoryMegabytes: 1024,
						}),
					),
				),
			];
			expect(lost.map(({ _tag }) => _tag)).toEqual([
				"NotFound",
				"NotFound",
				"NotFound",
				"TokenExpired",
			]);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

test(
	"an organization keeps an owner, and is only deleted when it's empty",
	() =>
		Effect.gen(function* () {
			const carol = yield* signIn("carol");
			const readSession = carol.Session({}).pipe(
				Stream.take(1),
				Stream.runCollect,
				Effect.map(([session]) => session?.organizations ?? []),
			);
			const [first] = yield* readSession;
			const organizationId = first?.id ?? "";
			const projectId = first?.projects[0]?.id ?? "";

			const refusals = [
				yield* Effect.flip(
					carol.RemoveMember({ organizationId, userId: "carol" }),
				),
				yield* Effect.flip(
					carol.SetMemberRole({
						organizationId,
						userId: "carol",
						role: "member",
					}),
				),
				yield* Effect.flip(carol.DeleteOrganization({ organizationId })),
			];
			expect(refusals.map(({ _tag }) => _tag)).toEqual([
				"Unavailable",
				"Unavailable",
				"Unavailable",
			]);

			yield* carol.DeleteProject({ projectId });
			yield* carol.DeleteOrganization({ organizationId });
			const left = yield* readSession;
			expect(left).toHaveLength(1);
			expect(left[0]?.id).not.toBe(organizationId);
		}).pipe(Effect.provide(Server), Effect.scoped, Effect.runPromise),
	20_000,
);

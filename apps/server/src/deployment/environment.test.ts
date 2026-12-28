import { expect, test } from "bun:test";
import { PgClient } from "@effect/sql-pg";
import {
	Managed,
	type Change,
	type Report,
} from "@foliumhq/protocol/deployment";
import { Effect, Redacted, Stream, Schema } from "effect";
import { openEnvironment } from "./environment";
import { testServer } from "./test-server";

const database = process.env.FOLIUM_TEST_DATABASE_URL;

const fixture = Effect.gen(function* () {
	if (!database) throw new Error("Missing test database");
	const api = testServer(database);
	const [account, secondUser] = yield* Effect.promise(async () => {
		try {
			return [await api.register(), await api.register()] as const;
		} finally {
			await api.dispose();
		}
	});
	const db = yield* openEnvironment;
	const workspace = yield* db.workspaceFor(account.userId);
	const secondWorkspace = yield* db.workspaceFor(secondUser.userId);
	if (!workspace || !secondWorkspace) throw new Error("Missing workspace");
	const [host] = yield* db.manage(workspace, {
		_tag: "ConnectServer",
		name: "Server",
	});
	const { id: serverId, token } =
		yield* Schema.decodeUnknownEffect(Managed)(host);
	if (!token) throw new Error("Missing server token");
	const [row] = yield* db.manage(workspace, {
		_tag: "CreateProject",
		name: "Project",
	});
	const { id } = yield* Schema.decodeUnknownEffect(Managed)(row);
	return { db, workspace, secondWorkspace, serverId, token, id };
});
test.skipIf(!database)(
	"deploying, replacing and discarding one service leaves the other service alone",
	async () => {
		if (!database) throw new Error("Missing test database");
		await Effect.gen(function* () {
			const { db, workspace, token, id, serverId } = yield* fixture;
			const environment = {
				watch: db.watch(workspace, id).pipe(
					Stream.map((snapshot) => snapshot.services),
					Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
				),
				change: (change: Change) => db.change(workspace, id, change),
				report: (report: Report) => db.report(token, report),
			};
			const pull = yield* Stream.toPull(environment.watch);
			const [initial] = yield* pull;
			const application = { image: "nginx:alpine", port: 80, serverId };
			const add = () =>
				environment.change({
					_tag: "Add",
					name: crypto.randomUUID(),
					application,
				});
			yield* add();
			const [first] = yield* pull;
			const a = first.at(-1);
			if (!a) throw new Error("Missing first service");
			expect(a.staged).toEqual(application);
			yield* add();
			const [second] = yield* pull;
			const b = second.at(-1);
			if (!b) throw new Error("Missing second service");
			expect(second).toHaveLength(initial.length + 2);
			const approve = environment.change({
				_tag: "Deploy",
				id: a.id,
				version: a.version,
			});
			expect(
				(yield* Effect.all([approve, approve], { concurrency: 2 })).flat(),
			).toHaveLength(1);
			const [approved] = yield* pull;
			const live = approved.find((s) => s.id === a.id);
			if (!live?.desired) throw new Error("Missing deployment");
			expect(live.desired.serviceId).toBe(a.id);
			expect(approved.at(-1)).toEqual(b);
			yield* environment.change({
				_tag: "Deploy",
				id: b.id,
				version: b.version,
			});
			const [both] = yield* pull;
			const other = both.at(-1);
			if (!other) throw new Error("Missing second service");
			expect(other.desired?.serviceId).toBe(b.id);
			yield* environment.change({
				_tag: "Stage",
				id: a.id,
				version: live.version,
				application: { ...application, port: 8080 },
			});
			const [edited] = yield* pull;
			const draft = edited.find((s) => s.id === a.id);
			if (!draft) throw new Error("Missing draft");
			expect(
				yield* environment.change({
					_tag: "Deploy",
					id: b.id,
					version: draft.version,
				}),
			).toHaveLength(0);
			yield* environment.change({
				_tag: "Deploy",
				id: a.id,
				version: draft.version,
			});
			const [updated] = yield* pull;
			expect(updated.at(-1)).toEqual(other);
			expect(
				yield* environment.report({
					revision: live.desired.revision,
					status: "failed",
					active: null,
				}),
			).toHaveLength(0);
			yield* add();
			const [pending] = yield* pull;
			const extra = pending.at(-1);
			if (!extra) throw new Error("Missing new draft");
			yield* environment.change({
				_tag: "Discard",
				id: extra.id,
				version: extra.version,
			});
			const [discarded] = yield* pull;
			expect(discarded).toEqual(updated);
			const latest = yield* Stream.runHead(environment.watch).pipe(
				Effect.flatMap(Effect.fromOption),
			);
			expect(latest).toEqual(updated);
			const current = latest.find((s) => s.id === a.id);
			if (!current?.desired) throw new Error("Missing replacement");
			expect(current.desired.port).toBe(8080);
			expect(
				yield* environment.change({
					_tag: "Remove",
					id: a.id,
					version: a.version,
				}),
			).toHaveLength(0);
			yield* environment.change({
				_tag: "Remove",
				id: a.id,
				version: current.version,
			});
			const [remaining] = yield* pull;
			expect(remaining).toEqual([other]);
			const assigned = yield* Stream.runHead(
				db.watchServer(workspace, token),
			).pipe(Effect.flatMap(Effect.fromOption));
			expect(assigned?.map((d) => d.serviceId)).toEqual([b.id]);
			expect(
				yield* environment.change({ _tag: "Add", name: a.name, application }),
			).toHaveLength(1);
		}).pipe(
			Effect.scoped,
			Effect.provide(PgClient.layer({ url: Redacted.make(database) })),
			Effect.runPromise,
		);
	},
);

test.skipIf(!database)(
	"only an assigned server can read or report deployments across projects until its token is rotated",
	async () => {
		if (!database) throw new Error("Missing test database");
		await Effect.gen(function* () {
			const { db, workspace, secondWorkspace, token, id, serverId } =
				yield* fixture;
			const [secondProject] = yield* db.manage(workspace, {
				_tag: "CreateProject",
				name: "Second",
			});
			const secondId = (yield* Schema.decodeUnknownEffect(Managed)(
				secondProject,
			)).id;
			const [otherHost] = yield* db.manage(secondWorkspace, {
				_tag: "ConnectServer",
				name: "Server",
			});
			const otherToken = (yield* Schema.decodeUnknownEffect(Managed)(otherHost))
				.token;
			if (!otherToken) throw new Error("Missing second token");
			const application = { image: "nginx:alpine", port: 80, serverId };

			yield* db.change(workspace, id, {
				_tag: "Add",
				application,
				name: "web",
			});
			const [a] = (yield* db.snapshot(workspace, id)).services;
			if (!a) throw new Error("Missing service");
			expect((yield* db.snapshot(secondWorkspace, id)).services).toHaveLength(
				0,
			);
			expect((yield* db.snapshot(secondWorkspace, id)).projects).toHaveLength(
				0,
			);
			expect(
				yield* db.change(secondWorkspace, id, {
					_tag: "Deploy",
					id: a.id,
					version: a.version,
				}),
			).toHaveLength(0);
			expect(
				yield* db.change(workspace, secondId, {
					_tag: "Discard",
					id: a.id,
					version: a.version,
				}),
			).toHaveLength(0);
			const sibling = { _tag: "Add", name: a.name, application } as const;
			expect(yield* db.change(workspace, secondId, sibling)).toHaveLength(1);
			expect(yield* db.change(workspace, id, sibling)).toHaveLength(0);
			const [copy] = (yield* db.snapshot(workspace, secondId)).services;
			if (!copy) throw new Error("Missing second project service");
			expect(copy.id).not.toBe(a.id);
			yield* db.change(workspace, secondId, {
				_tag: "Deploy",
				id: copy.id,
				version: copy.version,
			});

			yield* db.change(workspace, id, {
				_tag: "Deploy",
				id: a.id,
				version: a.version,
			});
			const [live] = (yield* db.snapshot(workspace, id)).services;
			if (!live?.desired) throw new Error("Missing deployment");
			const revision = live.desired.revision;
			expect(
				yield* db.report(otherToken, {
					revision,
					status: "failed",
					active: null,
				}),
			).toHaveLength(0);
			const targets = yield* Stream.runHead(
				db.watchServer(secondWorkspace, otherToken),
			).pipe(Effect.flatMap(Effect.fromOption));
			expect(targets).toEqual([]);
			const serverUpdates = yield* Stream.toPull(
				db
					.watchServer(workspace, token)
					.pipe(
						Stream.changesWith(
							(a, b) => JSON.stringify(a) === JSON.stringify(b),
						),
					),
			);
			const [deployments] = yield* serverUpdates;
			expect(deployments?.map((d) => d.serviceId).sort()).toEqual(
				[a.id, copy.id].sort(),
			);
			const [unrelated] = yield* db.manage(workspace, {
				_tag: "ConnectServer",
				name: "Unused",
			});
			const unused = (yield* Schema.decodeUnknownEffect(Managed)(unrelated))
				.token;
			if (!unused) throw new Error("Missing unused host token");
			expect(
				yield* Stream.runHead(db.watchServer(workspace, unused)).pipe(
					Effect.flatMap(Effect.fromOption),
				),
			).toEqual([]);
			expect(
				yield* db.report(unused, {
					revision,
					status: "failed",
					active: null,
				}),
			).toHaveLength(0);
			const report: Report = {
				revision,
				status: "live",
				active: { revision, port: 8080 },
			};
			expect(yield* db.report(token, report)).toHaveLength(1);
			const [rotation] = yield* db.manage(workspace, {
				_tag: "RotateToken",
				serverId,
			});
			const next = (yield* Schema.decodeUnknownEffect(Managed)(rotation)).token;
			if (!next) throw new Error("Missing new host token");
			expect(yield* db.authenticate(token)).toBeUndefined();
			expect((yield* db.authenticate(next))?.id).toBe(serverId);
			expect(
				yield* db.report(token, { revision, status: "failed", active: null }),
			).toHaveLength(0);
			expect(yield* serverUpdates).toEqual([null]);
		}).pipe(
			Effect.scoped,
			Effect.provide(PgClient.layer({ url: Redacted.make(database) })),
			Effect.runPromise,
		);
	},
);

test.skipIf(!database)(
	"moving one service keeps its previous server assigned until the destination is healthy",
	async () => {
		if (!database) throw new Error("Missing test database");
		await Effect.gen(function* () {
			const { db, workspace, token, serverId, id } = yield* fixture;
			const [host] = yield* db.manage(workspace, {
				_tag: "ConnectServer",
				name: "Second",
			});
			const destination = yield* Schema.decodeUnknownEffect(Managed)(host);
			if (!destination.token) throw new Error("Missing destination token");
			const targets = (credential: string) =>
				Stream.runHead(db.watchServer(workspace, credential)).pipe(
					Effect.flatMap(Effect.fromOption),
				);
			const services = db
				.snapshot(workspace, id)
				.pipe(Effect.map((snapshot) => snapshot.services));
			const application = { image: "nginx:alpine", port: 80, serverId };
			for (const name of ["web", "api"]) {
				yield* db.change(workspace, id, { _tag: "Add", name, application });
			}
			for (const { id: serviceId, version } of yield* services) {
				yield* db.change(workspace, id, {
					_tag: "Deploy",
					id: serviceId,
					version,
				});
			}
			const [web, api] = yield* services;
			if (!web?.desired || !api?.desired)
				throw new Error("Missing approved services");
			const revision = web.desired.revision;
			const active = { revision, port: 8000 };
			yield* db.report(token, { revision, status: "live", active });
			yield* db.change(workspace, id, {
				_tag: "Stage",
				id: web.id,
				version: web.version,
				application: { ...application, serverId: destination.id },
			});
			const [draft] = yield* services;
			if (!draft) throw new Error("Missing draft");
			expect(draft.staged?.serverId).toBe(destination.id);
			expect(draft.desired?.serverId).toBe(serverId);
			expect(yield* targets(destination.token)).toEqual([]);
			yield* db.change(workspace, id, {
				_tag: "Deploy",
				id: web.id,
				version: draft.version,
			});
			const [moving] = yield* services;
			if (!moving?.desired) throw new Error("Missing new revision");
			const next = moving.desired.revision;
			expect(
				(yield* targets(destination.token))?.map((d) => d.revision),
			).toEqual([next]);
			expect(
				yield* db.report(token, {
					revision: next,
					status: "live",
					active: { revision: next, port: 80 },
				}),
			).toHaveLength(0);
			expect(
				yield* db.report(destination.token, {
					revision: next,
					status: "live",
					active: null,
				}),
			).toHaveLength(0);
			yield* db.report(destination.token, {
				revision: next,
				status: "starting",
				active: null,
			});
			yield* db.report(destination.token, {
				revision: next,
				status: "failed",
				active: null,
			});
			const [failed] = yield* services;
			expect(failed?.actual?.active).toEqual(active);
			expect(failed?.activeServerId).toBe(serverId);
			expect((yield* targets(token))?.map((d) => d.revision).sort()).toEqual(
				[revision, api.desired.revision].sort(),
			);
			yield* db.report(destination.token, {
				revision: next,
				status: "live",
				active: { revision: next, port: 9000 },
			});
			const [moved, unchanged] = yield* services;
			expect(moved?.activeServerId).toBe(destination.id);
			expect(unchanged).toEqual(api);
			expect((yield* targets(token))?.map((d) => d.revision)).toEqual([
				api.desired.revision,
			]);
			expect(
				(yield* db.snapshot(workspace, null)).projects[0]?.serverCount,
			).toBe(2);
		}).pipe(
			Effect.scoped,
			Effect.provide(PgClient.layer({ url: Redacted.make(database) })),
			Effect.runPromise,
		);
	},
);

import { CurrentUser } from "@foliumhq/api/auth";
import {
	DeploymentLogsRpc,
	DeploymentsRpc,
	type LogLine,
} from "@foliumhq/api/deployment";
import { NotFound } from "@foliumhq/api/not-found";
import { Unavailable } from "@foliumhq/api/unavailable";
import { Live, Reader, Writer } from "@foliumhq/live/live";
import * as LiveHandlers from "@foliumhq/live/live-handlers";
import { and, asc, desc, eq, getTableColumns, gt } from "drizzle-orm";
import { DateTime, Effect, Option, Order, Ref, Stream } from "effect";
import { members } from "../db/auth-tables";
import { deploymentLogs, deployments, servers } from "../db/deploy-tables";
import { projects, services } from "../db/project-tables";
import { isMoving } from "../hosting/is-hosted";
import { findProject, findService } from "../projects/find-owned";
import { AppLogs, parseTime } from "./app-logs";
import { placeDeployments } from "./place-deployments";
import { startDeployment } from "./start-deployment";
import { toDeployment } from "./to-deployment";

const findDeployment = Effect.fn("findDeployment")(function* (id: string) {
	const db = yield* Reader;
	const user = yield* CurrentUser;
	const [deployment] = yield* db
		.select(getTableColumns(deployments))
		.from(deployments)
		.innerJoin(services, eq(services.id, deployments.serviceId))
		.innerJoin(projects, eq(projects.id, services.projectId))
		.innerJoin(members, eq(members.organizationId, projects.organizationId))
		.where(and(eq(deployments.id, id), eq(members.userId, user.id)));
	if (deployment === undefined) {
		return yield* new NotFound({ entity: "deployment", id });
	}
	return deployment;
});

export const DeploymentsLive = LiveHandlers.toLayer(DeploymentsRpc)({
	Deployments: Effect.fn("Deployments")(function* ({ serviceId }) {
		const db = yield* Reader;
		yield* findService(serviceId);
		const rows = yield* db
			.select()
			.from(deployments)
			.leftJoin(servers, eq(servers.id, deployments.serverId))
			.where(eq(deployments.serviceId, serviceId))
			.orderBy(
				desc(eq(deployments.status, "live")),
				desc(deployments.createdAt),
			)
			.limit(50);
		return rows
			.map((row) => toDeployment(row.deployments, row.servers))
			.toSorted((a, b) => Order.flip(DateTime.Order)(a.createdAt, b.createdAt));
	}),
	Redeploy: Effect.fn("Redeploy")(function* ({ serviceId }) {
		const { name } = yield* findService(serviceId);
		if (yield* isMoving(serviceId)) {
			return yield* new Unavailable({
				message: `${name} is moving to PlanetScale. Cancel the move first`,
			});
		}
		yield* startDeployment(serviceId);
	}),
	CancelDeployment: Effect.fn("CancelDeployment")(function* ({ deploymentId }) {
		const db = yield* Writer;
		const { status, serviceId } = yield* findDeployment(deploymentId);
		if (status !== "running") return;
		yield* db
			.update(deployments)
			.set({ status: "cancelled" })
			.where(eq(deployments.id, deploymentId));
		const { projectId } = yield* findService(serviceId);
		const { organizationId } = yield* findProject(projectId);
		yield* placeDeployments(organizationId);
	}),
});

const PAGE_SIZE = 500;

export const DeploymentLogsLive = DeploymentLogsRpc.toLayer(
	Effect.gen(function* () {
		const live = yield* Live;
		const appLogs = yield* AppLogs;

		const findRecentStart = Effect.fnUntraced(function* (id: string) {
			const db = yield* Reader;
			const [before = { line: -1 }] = yield* db
				.select({ line: deploymentLogs.line })
				.from(deploymentLogs)
				.where(eq(deploymentLogs.deploymentId, id))
				.orderBy(desc(deploymentLogs.line))
				.offset(PAGE_SIZE)
				.limit(1);
			return before.line;
		});

		const readPage = Effect.fnUntraced(function* (id: string, after: number) {
			const db = yield* Reader;
			const { status } = yield* findDeployment(id);
			const rows = yield* db
				.select()
				.from(deploymentLogs)
				.where(
					and(
						eq(deploymentLogs.deploymentId, id),
						gt(deploymentLogs.line, after),
					),
				)
				.orderBy(asc(deploymentLogs.line))
				.limit(PAGE_SIZE);
			const lines = rows.map((row) => ({
				...row,
				at: DateTime.fromDateUnsafe(row.at),
			}));
			return { lines, isRunning: status === "running" };
		});

		const readSaved = (deploymentId: string, start: number) =>
			Stream.paginate(start, (after) =>
				live.read(readPage(deploymentId, after)).pipe(
					Effect.map(({ lines, isRunning }) => {
						const next = lines.at(-1)?.line ?? Math.max(after, 0);
						const hasMore = isRunning || lines.length === PAGE_SIZE;
						return [
							lines,
							hasMore ? Option.some(next) : Option.none<number>(),
						] as const;
					}),
					Effect.delay(after === start ? 0 : "300 millis"),
				),
			);

		const readApp = Effect.fnUntraced(function* (
			deploymentId: string,
			isFollowing: boolean,
			saved: ReadonlyArray<LogLine>,
		) {
			const deployment = yield* live.read(findDeployment(deploymentId));
			if (deployment.status !== "live" || deployment.serverId === null) {
				return Stream.empty;
			}
			const shown = saved.filter(({ phase }) => phase === "start");
			const lastLine = saved.at(-1)?.line ?? 0;
			const batches = appLogs.watch(
				deployment.serverId,
				deploymentId,
				shown.map(({ text }) => text),
			);
			const stopped = live.query(findDeployment(deploymentId)).pipe(
				Stream.filter(({ status }) => status !== "live"),
				Stream.runHead,
			);
			return (
				isFollowing
					? batches.pipe(Stream.interruptWhen(stopped))
					: batches.pipe(
							Stream.take(1),
							Stream.interruptWhen(Effect.sleep("3 seconds")),
						)
			).pipe(
				Stream.flatMap(Stream.fromIterable),
				Stream.map(({ number, at, text }): LogLine => ({
					line: lastLine + number,
					phase: "start",
					at: parseTime(at),
					text,
				})),
			);
		});

		return {
			DeploymentLogs: ({
				deploymentId,
				isFollowing = false,
				isRecentOnly = false,
			}) =>
				Stream.unwrap(
					Effect.gen(function* () {
						const saved = yield* Ref.make<ReadonlyArray<LogLine>>([]);
						const start = isRecentOnly
							? yield* live.read(findRecentStart(deploymentId))
							: -1;
						return readSaved(deploymentId, start).pipe(
							Stream.chunks,
							Stream.tap((page) =>
								Ref.update(saved, (lines) => [
									...lines,
									...page.filter(({ phase }) => phase !== "build"),
								]),
							),
							Stream.flattenArray,
							Stream.concat(
								Stream.unwrap(
									Effect.flatMap(Ref.get(saved), (lines) =>
										readApp(deploymentId, isFollowing, lines),
									),
								),
							),
						);
					}),
				),
		};
	}),
);

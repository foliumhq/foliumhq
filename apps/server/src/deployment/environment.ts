import { PgClient } from "@effect/sql-pg";
import {
	type Change,
	Deployment,
	type Report,
} from "@foliumhq/protocol/deployment";
import { Effect, Schema } from "effect";
import { liveQuery } from "../live-query";
import { migrate } from "./migrations";
import { openWorkspaces, tokenHash } from "./workspaces";

export const openEnvironment = Effect.gen(function* () {
	const sql = yield* PgClient.PgClient;
	yield* migrate;

	const workspaces = yield* openWorkspaces;
	const subscribe = yield* liveQuery;
	const watch = (workspaceId: string, projectId: string | null) =>
		subscribe(workspaceId, workspaces.snapshot(workspaceId, projectId));
	const watchServer = (workspaceId: string, token: string) =>
		subscribe(
			workspaceId,
			sql`
		SELECT COALESCE((
			SELECT jsonb_agg(d.application || jsonb_build_object('revision',d.revision,'serviceId',s.id) ORDER BY s.id)
			FROM services s JOIN deployments desired ON desired.revision=s.desired
			JOIN deployments d ON d.service_id=s.id AND d.server_id=h.id
				AND d.revision=CASE WHEN desired.server_id=h.id THEN s.desired
					ELSE (s.actual #>> '{active,revision}')::uuid END
			WHERE s.workspace_id=h.workspace_id
		),'[]') AS deployments
		FROM servers h WHERE h.workspace_id=${workspaceId} AND h.token_hash=${tokenHash(token)}
	`.pipe(
				Effect.flatMap(([row]) =>
					Schema.decodeUnknownEffect(Schema.NullOr(Schema.Array(Deployment)))(
						row?.deployments ?? null,
					),
				),
			),
		);

	const change = (workspaceId: string, projectId: string, input: Change) => {
		const placement = (
			serverId: string | null,
		) => sql`(${serverId}::uuid IS NULL OR EXISTS(
			SELECT FROM servers WHERE workspace_id=${workspaceId} AND id=${serverId}
		))`;
		if (input._tag === "Add") {
			const { serverId, ...application } = input.application;
			return sql`INSERT INTO services (workspace_id,project_id,name,staged,staged_server_id)
				SELECT workspace_id,id,${input.name},${sql.json(application)},${serverId}::uuid FROM projects
				WHERE workspace_id=${workspaceId} AND id=${projectId} AND ${placement(serverId)}
				ON CONFLICT (project_id,name) WHERE removed_at IS NULL DO NOTHING RETURNING id`;
		}
		const service = sql`workspace_id=${workspaceId} AND project_id=${projectId} AND id=${input.id} AND removed_at IS NULL`;
		if (input._tag === "Move")
			return sql`UPDATE services SET position=${sql.json(input.position)} WHERE ${service} RETURNING id`;
		const target = sql`${service} AND version = ${input.version}`;
		if (input._tag === "Remove") {
			return sql`UPDATE services SET removed_at=now(),desired=NULL,actual=NULL,staged=NULL,staged_server_id=NULL,version=gen_random_uuid()
				WHERE ${target} AND desired IS NOT NULL RETURNING id`;
		}
		if (input._tag === "Deploy") {
			return sql`
				WITH release AS (
					INSERT INTO deployments (workspace_id,service_id,application,server_id)
					SELECT workspace_id,id,staged,staged_server_id FROM services
					WHERE ${target} AND staged IS NOT NULL AND staged_server_id IS NOT NULL FOR UPDATE
					RETURNING revision, service_id
				)
				UPDATE services SET desired = release.revision,
					staged = NULL, staged_server_id=NULL, version = gen_random_uuid()
				FROM release WHERE id = release.service_id AND ${target}
				RETURNING id
			`;
		}
		if (input._tag === "Discard") {
			return sql`WITH removed AS (
				DELETE FROM services WHERE ${target} AND desired IS NULL RETURNING id
			), cleared AS (
				UPDATE services SET staged = NULL, staged_server_id=NULL, version = gen_random_uuid()
				WHERE ${target} AND desired IS NOT NULL AND staged IS NOT NULL RETURNING id
			) SELECT id FROM removed UNION ALL SELECT id FROM cleared`;
		}
		const { serverId, ...application } = input.application;
		return sql`UPDATE services SET staged=${sql.json(application)},staged_server_id=${serverId},version=gen_random_uuid()
			WHERE ${target} AND ${placement(serverId)} RETURNING id`;
	};

	const report = (token: string, actual: Report) => {
		if (
			(actual.status === "live") !==
			(actual.active?.revision === actual.revision)
		)
			return Effect.succeed([]);
		const next = sql`CASE WHEN ${actual.status}::text <> 'live' AND EXISTS(
			SELECT FROM deployments previous WHERE previous.revision=(s.actual #>> '{active,revision}')::uuid
				AND previous.service_id=s.id AND previous.server_id<>h.id
		) THEN jsonb_set(${sql.json(actual)},'{active}',s.actual->'active') ELSE ${sql.json(actual)} END`;
		return sql`UPDATE services s SET actual=${next}
			FROM deployments d JOIN servers h ON h.id=d.server_id
			WHERE s.desired=d.revision AND d.revision=${actual.revision}
			AND s.workspace_id=h.workspace_id AND h.token_hash=${tokenHash(token)}
			AND (${actual.active?.revision ?? null}::uuid IS NULL OR EXISTS(
				SELECT FROM deployments a WHERE a.service_id=s.id AND a.server_id=h.id
				AND a.revision=${actual.active?.revision ?? null}))
			AND s.actual IS DISTINCT FROM ${next} RETURNING s.id`;
	};

	return { ...workspaces, watch, watchServer, change, report };
});

import { createHash, randomBytes } from "node:crypto";
import { PgClient } from "@effect/sql-pg";
import { type Manage, WorkspaceSnapshot } from "@foliumhq/protocol/deployment";
import { Config, Effect, Option, Schema } from "effect";

export function tokenHash(token: string) {
	return createHash("sha256").update(token).digest("hex");
}

function withToken(token: string) {
	return (rows: readonly { readonly id: string }[]) =>
		rows.map(({ id }) => ({ id, token }));
}

export const openWorkspaces = Effect.gen(function* () {
	const sql = yield* PgClient.PgClient;
	const owner = yield* Config.option(
		Config.NonEmptyString("FOLIUM_LEGACY_OWNER_ID"),
	);
	if (Option.isSome(owner)) {
		yield* sql.withTransaction(
			Effect.gen(function* () {
				const [legacy] = yield* sql<{
					id: string;
				}>`SELECT id FROM workspaces WHERE owner_id IS NULL FOR UPDATE`;
				if (!legacy) return;
				const [workspace] = yield* sql<{
					id: string;
				}>`SELECT id FROM workspaces WHERE owner_id=${owner.value}`;
				if (!workspace)
					return yield* Effect.die("Unknown FOLIUM_LEGACY_OWNER_ID");
				const token = yield* Config.NonEmptyString("FOLIUM_DAEMON_TOKEN");
				if (token === (yield* Config.NonEmptyString("FOLIUM_TOKEN")))
					return yield* Effect.die(
						"The registration code and server token must differ",
					);
				const [server] = yield* sql<{
					id: string;
				}>`INSERT INTO servers (workspace_id,name,token_hash)
				VALUES (${workspace.id},'Imported',${tokenHash(token)}) RETURNING id`;
				if (!server) return yield* Effect.die("Failed to import server");
				const [project] = yield* sql<{
					id: string;
				}>`UPDATE projects SET workspace_id=${workspace.id} WHERE workspace_id=${legacy.id} RETURNING id`;
				if (!project) return yield* Effect.die("Missing imported project");
				yield* sql`UPDATE services SET staged_server_id=${server.id} WHERE project_id=${project.id} AND staged IS NOT NULL`;
				yield* sql`UPDATE deployments d SET server_id=${server.id} FROM services s WHERE s.id=d.service_id AND s.project_id=${project.id}`;
				yield* sql`DELETE FROM workspaces WHERE id=${legacy.id}`;
			}),
		);
	}

	const workspaceFor = (userId: string) =>
		sql<{
			id: string;
		}>`SELECT id FROM workspaces WHERE owner_id=${userId}`.pipe(
			Effect.map(([row]) => row?.id),
		);
	const authenticate = (token: string) =>
		sql<{ id: string; workspace_id: string }>`
		SELECT id,workspace_id FROM servers WHERE token_hash=${tokenHash(token)}
	`.pipe(Effect.map(([server]) => server));

	const snapshot = (workspaceId: string, projectId: string | null) =>
		sql`
		SELECT w.id,
			COALESCE((SELECT jsonb_agg(jsonb_build_object(
				'id',p.id,'name',p.name,'serviceCount',counts.services,'serverCount',counts.servers
			) ORDER BY p.created_at,p.id)
			FROM projects p CROSS JOIN LATERAL (
				SELECT count(DISTINCT s.id) AS services,count(DISTINCT placement.server_id) AS servers
				FROM services s LEFT JOIN deployments d ON d.revision=s.desired
				LEFT JOIN deployments a ON a.revision=(s.actual #>> '{active,revision}')::uuid
				CROSS JOIN LATERAL (VALUES(s.staged_server_id),(d.server_id),(a.server_id)) placement(server_id)
				WHERE s.project_id=p.id AND s.removed_at IS NULL
			) counts WHERE p.workspace_id=w.id),'[]') AS projects,
			COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name)
				FROM servers WHERE workspace_id=w.id),'[]') AS servers,
			COALESCE((SELECT jsonb_agg(jsonb_build_object(
				'id',s.id,'name',s.name,'version',s.version,
				'staged',s.staged || jsonb_build_object('serverId',s.staged_server_id),
				'actual',s.actual,'activeServerId',a.server_id,'position',s.position,
				'desired',d.application || jsonb_build_object('revision',d.revision,'serviceId',s.id,'serverId',d.server_id)
			) ORDER BY s.created_at,s.id)
				FROM services s LEFT JOIN deployments d ON d.revision=s.desired
				LEFT JOIN deployments a ON a.revision=(s.actual #>> '{active,revision}')::uuid AND a.service_id=s.id
				WHERE s.workspace_id=w.id AND s.project_id=${projectId} AND s.removed_at IS NULL),'[]') AS services
		FROM workspaces w WHERE w.id=${workspaceId}
	`.pipe(
			Effect.flatMap(([row]) =>
				Schema.decodeUnknownEffect(WorkspaceSnapshot)(row),
			),
		);

	const manage = Effect.fnUntraced(function* (
		workspaceId: string,
		input: Manage,
	) {
		switch (input._tag) {
			case "CreateProject":
				return yield* sql`INSERT INTO projects(workspace_id,name) VALUES (${workspaceId},${input.name})
					ON CONFLICT DO NOTHING RETURNING id,NULL AS token`;
			case "RenameProject":
				return yield* sql`UPDATE projects SET name=${input.name}
					WHERE id=${input.projectId} AND workspace_id=${workspaceId}
					AND NOT EXISTS (SELECT FROM projects WHERE workspace_id=${workspaceId} AND name=${input.name} AND id<>${input.projectId})
					RETURNING id,NULL AS token`;
			case "ConnectServer": {
				const token = randomBytes(32).toString("hex");
				return yield* sql<{
					id: string;
				}>`INSERT INTO servers(workspace_id,name,token_hash)
					VALUES (${workspaceId},${input.name},${tokenHash(token)})
					ON CONFLICT DO NOTHING RETURNING id`.pipe(
					Effect.map(withToken(token)),
				);
			}
			case "RotateToken": {
				const token = randomBytes(32).toString("hex");
				return yield* sql<{
					id: string;
				}>`UPDATE servers SET token_hash=${tokenHash(token)}
					WHERE workspace_id=${workspaceId} AND id=${input.serverId} RETURNING id`.pipe(
					Effect.map(withToken(token)),
				);
			}
		}
	});
	return { workspaceFor, snapshot, manage, authenticate };
});

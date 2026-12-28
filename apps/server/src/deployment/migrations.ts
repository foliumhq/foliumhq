import { Effect } from "effect";
import { Migrator, SqlClient } from "effect/sql";

export const migrate = Migrator.make({})({
	loader: Migrator.fromRecord({
		"0001_deployments": Effect.gen(function* () {
			const sql = yield* SqlClient.SqlClient;
			yield* sql`CREATE TABLE deployments (
				revision uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				application jsonb NOT NULL,
				created_at timestamptz NOT NULL DEFAULT now()
			)`;
			yield* sql`CREATE TABLE environment (
				id boolean PRIMARY KEY DEFAULT true CHECK (id),
				version uuid NOT NULL DEFAULT gen_random_uuid(),
				staged jsonb,
				desired uuid REFERENCES deployments,
				actual jsonb
			)`;
			yield* sql`INSERT INTO environment DEFAULT VALUES`;
			yield* sql`CREATE FUNCTION environment_changed() RETURNS trigger LANGUAGE plpgsql AS $$
				BEGIN
					PERFORM pg_notify('environment', '');
					RETURN NEW;
				END
			$$`;
			yield* sql`CREATE TRIGGER publish_environment AFTER UPDATE ON environment
				FOR EACH ROW EXECUTE FUNCTION environment_changed()`;
		}),
		"0002_services": Effect.gen(function* () {
			const sql = yield* SqlClient.SqlClient;
			yield* sql`CREATE TABLE services (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				name text NOT NULL UNIQUE,
				version uuid NOT NULL DEFAULT gen_random_uuid(),
				staged jsonb,
				desired uuid UNIQUE REFERENCES deployments,
				actual jsonb,
				created_at timestamptz NOT NULL DEFAULT now()
			)`;
			yield* sql`INSERT INTO services (id, name, version, staged, desired, actual)
				SELECT '00000000-0000-4000-8000-000000000001', 'app', version, staged, desired, actual
				FROM environment WHERE staged IS NOT NULL OR desired IS NOT NULL`;
			yield* sql`ALTER TABLE deployments ADD COLUMN service_id uuid REFERENCES services`;
			yield* sql`UPDATE deployments SET service_id = (SELECT id FROM services)`;
			yield* sql`ALTER TABLE deployments ALTER COLUMN service_id SET NOT NULL`;
			yield* sql`DROP TABLE environment`;
			yield* sql`CREATE TRIGGER publish_environment AFTER INSERT OR UPDATE OR DELETE ON services
				FOR EACH ROW EXECUTE FUNCTION environment_changed()`;
		}),
		"0003_workspaces": Effect.gen(function* () {
			const sql = yield* SqlClient.SqlClient;
			yield* sql`CREATE TABLE workspaces (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				owner_id text UNIQUE REFERENCES "user"(id)
			)`;
			yield* sql`CREATE FUNCTION create_workspace() RETURNS trigger LANGUAGE plpgsql AS $$
				BEGIN
					INSERT INTO workspaces(owner_id) VALUES (NEW.id);
					RETURN NEW;
				END
			$$`;
			yield* sql`CREATE TRIGGER personal_workspace AFTER INSERT ON "user"
				FOR EACH ROW EXECUTE FUNCTION create_workspace()`;
			yield* sql`INSERT INTO workspaces(owner_id) SELECT id FROM "user"`;
			yield* sql`CREATE TABLE servers (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				workspace_id uuid NOT NULL REFERENCES workspaces,
				name text NOT NULL,
				token_hash text UNIQUE NOT NULL,
				UNIQUE(workspace_id,id),
				UNIQUE(workspace_id,name)
			)`;
			yield* sql`CREATE TABLE projects (
				id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
				workspace_id uuid NOT NULL REFERENCES workspaces,
				name text NOT NULL,
				server_id uuid,
				created_at timestamptz NOT NULL DEFAULT now(),
				UNIQUE(workspace_id,id),
				UNIQUE(workspace_id,name),
				FOREIGN KEY (workspace_id,server_id) REFERENCES servers(workspace_id,id)
			)`;
			yield* sql`CREATE INDEX projects_server ON projects(server_id)`;
			yield* sql`DROP TRIGGER publish_environment ON services`;
			yield* sql`ALTER TABLE services DROP CONSTRAINT services_name_key,
				ADD COLUMN project_id uuid, ADD COLUMN workspace_id uuid, ADD COLUMN position jsonb`;
			yield* sql`WITH legacy AS (
				INSERT INTO workspaces(owner_id) SELECT NULL WHERE EXISTS(SELECT FROM services) RETURNING id
			), imported AS (
				INSERT INTO projects(workspace_id,name) SELECT id,'Imported' FROM legacy RETURNING *
			)
			UPDATE services SET workspace_id=imported.workspace_id,project_id=imported.id FROM imported`;
			yield* sql`ALTER TABLE services ALTER COLUMN project_id SET NOT NULL,
				ALTER COLUMN workspace_id SET NOT NULL, ADD UNIQUE(project_id,name),
				ADD FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ON UPDATE CASCADE`;
			yield* sql`ALTER TABLE deployments ADD UNIQUE(service_id,revision)`;
			yield* sql`ALTER TABLE services ADD FOREIGN KEY (id,desired) REFERENCES deployments(service_id,revision)`;
			yield* sql`CREATE OR REPLACE FUNCTION environment_changed() RETURNS trigger LANGUAGE plpgsql AS $$
				BEGIN
					PERFORM pg_notify('environment', COALESCE(NEW.workspace_id, OLD.workspace_id)::text);
					RETURN NULL;
				END
			$$`;
			for (const table of ["services", "projects", "servers"]) {
				yield* sql`CREATE TRIGGER publish_environment AFTER INSERT OR UPDATE OR DELETE ON ${sql(table)}
					FOR EACH ROW EXECUTE FUNCTION environment_changed()`;
			}
			yield* sql`CREATE FUNCTION session_ended() RETURNS trigger LANGUAGE plpgsql AS $$
				BEGIN
					PERFORM pg_notify('environment', id::text) FROM workspaces WHERE owner_id = OLD."userId";
					RETURN NULL;
				END
			$$`;
			yield* sql`CREATE TRIGGER end_session AFTER DELETE ON "session"
				FOR EACH ROW EXECUTE FUNCTION session_ended()`;
		}),
		"0004_service_placement": Effect.gen(function* () {
			const sql = yield* SqlClient.SqlClient;
			yield* sql`ALTER TABLE services ADD COLUMN staged_server_id uuid,
				ADD FOREIGN KEY (workspace_id,staged_server_id) REFERENCES servers(workspace_id,id),
				ADD UNIQUE(workspace_id,id)`;
			yield* sql`ALTER TABLE deployments ADD COLUMN server_id uuid, ADD COLUMN workspace_id uuid`;
			yield* sql`UPDATE services s SET staged_server_id=p.server_id FROM projects p
				WHERE p.id=s.project_id AND s.staged IS NOT NULL`;
			yield* sql`UPDATE deployments d SET server_id=p.server_id,workspace_id=p.workspace_id
				FROM services s JOIN projects p ON p.id=s.project_id WHERE s.id=d.service_id`;
			yield* sql`ALTER TABLE deployments ALTER COLUMN workspace_id SET NOT NULL,
				ADD FOREIGN KEY (workspace_id,service_id) REFERENCES services(workspace_id,id) ON UPDATE CASCADE,
				ADD FOREIGN KEY (workspace_id,server_id) REFERENCES servers(workspace_id,id)`;
			yield* sql`CREATE INDEX deployments_server ON deployments(server_id,service_id)`;
			yield* sql`ALTER TABLE projects DROP COLUMN server_id`;
		}),
		"0005_remove_service": Effect.gen(function* () {
			const sql = yield* SqlClient.SqlClient;
			yield* sql`ALTER TABLE services ADD COLUMN removed_at timestamptz,
				DROP CONSTRAINT services_project_id_name_key`;
			yield* sql`CREATE UNIQUE INDEX service_names ON services(project_id,name) WHERE removed_at IS NULL`;
		}),
	}),
});

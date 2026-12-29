CREATE TABLE "deployment_logs" (
	"line" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "deployment_logs_line_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"deployment_id" text NOT NULL,
	"phase" text NOT NULL,
	"text" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deployments" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid(),
	"service_id" text NOT NULL,
	"server_id" text,
	"image" text,
	"commit" jsonb,
	"status" text DEFAULT 'running' NOT NULL,
	"build" jsonb NOT NULL,
	"deploy" jsonb NOT NULL,
	"start" jsonb NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "install_tokens" (
	"token_hash" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "server_heartbeats" (
	"server_id" text PRIMARY KEY,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "servers" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"provider" text DEFAULT 'own' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"specs" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"free_percent" integer DEFAULT 100 NOT NULL,
	"error" text,
	"credential_hash" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "server_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "environment" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "volume_path" text;--> statement-breakpoint
CREATE INDEX "deployment_logs_deployment_id_line_index" ON "deployment_logs" ("deployment_id","line");--> statement-breakpoint
CREATE INDEX "deployments_service_id_index" ON "deployments" ("service_id");--> statement-breakpoint
CREATE INDEX "deployments_server_id_index" ON "deployments" ("server_id");--> statement-breakpoint
CREATE INDEX "servers_organization_id_index" ON "servers" ("organization_id");--> statement-breakpoint
ALTER TABLE "deployment_logs" ADD CONSTRAINT "deployment_logs_deployment_id_deployments_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "install_tokens" ADD CONSTRAINT "install_tokens_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "server_heartbeats" ADD CONSTRAINT "server_heartbeats_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "servers" ADD CONSTRAINT "servers_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;
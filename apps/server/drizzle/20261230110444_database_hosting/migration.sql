CREATE TABLE "host_accounts" (
	"organization_id" text,
	"host" text,
	"encrypted_tokens" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_accounts_pkey" PRIMARY KEY("organization_id","host")
);
--> statement-breakpoint
CREATE TABLE "hostings" (
	"service_id" text PRIMARY KEY,
	"host" text NOT NULL,
	"status" text NOT NULL,
	"move_id" text NOT NULL,
	"database" text NOT NULL,
	"url" text,
	"connection_url" text,
	"old_server_id" text,
	"old_copy_until" timestamp with time zone,
	"gateway_deployment_id" text,
	"gateway_password" text,
	"app_ids" jsonb DEFAULT '[]' NOT NULL,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "has_change_log" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "daemon_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "host_accounts" ADD CONSTRAINT "host_accounts_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "hostings" ADD CONSTRAINT "hostings_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "hostings" ADD CONSTRAINT "hostings_old_server_id_servers_id_fkey" FOREIGN KEY ("old_server_id") REFERENCES "servers"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "hostings" ADD CONSTRAINT "hostings_gateway_deployment_id_deployments_id_fkey" FOREIGN KEY ("gateway_deployment_id") REFERENCES "deployments"("id") ON DELETE SET NULL;
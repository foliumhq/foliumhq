CREATE TABLE "public_ports" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text,
	"user_id" text,
	"service_id" text,
	"protocol" text NOT NULL,
	"port" integer NOT NULL,
	"public_port" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_ports_protocol_public_port_unique" UNIQUE("protocol","public_port")
);
--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "is_direct" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "direct_server_id" text;--> statement-breakpoint
CREATE INDEX "public_ports_service_id_index" ON "public_ports" ("service_id");--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_direct_server_id_servers_id_fkey" FOREIGN KEY ("direct_server_id") REFERENCES "servers"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "public_ports" ADD CONSTRAINT "public_ports_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "public_ports" ADD CONSTRAINT "public_ports_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "public_ports" ADD CONSTRAINT "public_ports_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE SET NULL;
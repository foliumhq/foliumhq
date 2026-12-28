CREATE TABLE "domains" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid(),
	"service_id" text NOT NULL,
	"server_id" text,
	"name" text NOT NULL,
	"is_folium" boolean NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"verified_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tunnels" (
	"server_id" text PRIMARY KEY,
	"tunnel_id" text NOT NULL,
	"token" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "address" text;--> statement-breakpoint
CREATE INDEX "domains_service_id_index" ON "domains" ("service_id");--> statement-breakpoint
CREATE INDEX "domains_name_index" ON "domains" ("name");--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "tunnels" ADD CONSTRAINT "tunnels_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;
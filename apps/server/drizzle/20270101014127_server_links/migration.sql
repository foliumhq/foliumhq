CREATE TABLE "link_requests" (
	"server_id" text,
	"peer_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "link_requests_pkey" PRIMARY KEY("server_id","peer_id")
);
--> statement-breakpoint
CREATE TABLE "network_checks" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"hostname" text NOT NULL,
	"vendor" text,
	"address" text,
	"router" text NOT NULL,
	"problem" text,
	"answers" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "server_links" (
	"server_id" text,
	"peer_id" text,
	"is_connected" boolean NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "server_links_pkey" PRIMARY KEY("server_id","peer_id")
);
--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "mesh_endpoint" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "router" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "vendor" text;--> statement-breakpoint
CREATE INDEX "link_requests_peer_id_index" ON "link_requests" ("peer_id");--> statement-breakpoint
CREATE INDEX "network_checks_organization_id_index" ON "network_checks" ("organization_id");--> statement-breakpoint
CREATE INDEX "network_checks_token_hash_created_at_index" ON "network_checks" ("token_hash","created_at");--> statement-breakpoint
CREATE INDEX "server_links_peer_id_index" ON "server_links" ("peer_id");--> statement-breakpoint
ALTER TABLE "link_requests" ADD CONSTRAINT "link_requests_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "link_requests" ADD CONSTRAINT "link_requests_peer_id_servers_id_fkey" FOREIGN KEY ("peer_id") REFERENCES "servers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "network_checks" ADD CONSTRAINT "network_checks_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "server_links" ADD CONSTRAINT "server_links_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "server_links" ADD CONSTRAINT "server_links_peer_id_servers_id_fkey" FOREIGN KEY ("peer_id") REFERENCES "servers"("id") ON DELETE CASCADE;
CREATE TABLE "private_proxies" (
	"project_id" text,
	"server_id" text,
	"host" integer NOT NULL,
	CONSTRAINT "private_proxies_pkey" PRIMARY KEY("project_id","server_id")
);
--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "points_here" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "private_proxies" ADD CONSTRAINT "private_proxies_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "private_proxies" ADD CONSTRAINT "private_proxies_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;
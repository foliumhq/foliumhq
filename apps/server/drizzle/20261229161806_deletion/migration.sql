CREATE TABLE "volume_removals" (
	"service_id" text,
	"server_id" text,
	CONSTRAINT "volume_removals_pkey" PRIMARY KEY("server_id","service_id")
);
--> statement-breakpoint
ALTER TABLE "services" DROP CONSTRAINT "services_project_id_name_unique";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "is_cli" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "purge_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "purge_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "services_project_id_name_index" ON "services" ("project_id","name") WHERE ("purge_at" is null);--> statement-breakpoint
ALTER TABLE "volume_removals" ADD CONSTRAINT "volume_removals_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;
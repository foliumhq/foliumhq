CREATE TABLE "variable_scans" (
	"service_id" text PRIMARY KEY,
	"sha" text NOT NULL,
	"found" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "variable_scans" ADD CONSTRAINT "variable_scans_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;
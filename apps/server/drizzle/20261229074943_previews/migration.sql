CREATE TABLE "previews" (
	"service_id" text PRIMARY KEY,
	"deployment_id" text NOT NULL,
	"image" bytea
);
--> statement-breakpoint
ALTER TABLE "previews" ADD CONSTRAINT "previews_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;
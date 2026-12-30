CREATE TABLE "build_machines" (
	"service_id" text PRIMARY KEY,
	"sandbox_id" text NOT NULL,
	"idle_since" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "build_machines" ADD CONSTRAINT "build_machines_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;
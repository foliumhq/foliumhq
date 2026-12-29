CREATE TABLE "build_offsets" (
	"deployment_id" text PRIMARY KEY,
	"sandbox_id" text NOT NULL,
	"stdout_offset" integer NOT NULL,
	"stderr_offset" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "build_offsets" ADD CONSTRAINT "build_offsets_deployment_id_deployments_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments"("id") ON DELETE CASCADE;
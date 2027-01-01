CREATE TABLE "github_checks" (
	"deployment_id" text PRIMARY KEY,
	"check_id" bigint,
	"sha" text NOT NULL,
	"title" text NOT NULL,
	"is_finished" boolean NOT NULL
);
--> statement-breakpoint
CREATE INDEX "github_checks_check_id_index" ON "github_checks" ("check_id");--> statement-breakpoint
ALTER TABLE "github_checks" ADD CONSTRAINT "github_checks_deployment_id_deployments_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments"("id") ON DELETE CASCADE;
CREATE TABLE "organization_plans" (
	"organization_id" text PRIMARY KEY,
	"plan" text NOT NULL,
	"server_limit" integer NOT NULL,
	"next_plan" text,
	"next_plan_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "organization_plans" ADD CONSTRAINT "organization_plans_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;
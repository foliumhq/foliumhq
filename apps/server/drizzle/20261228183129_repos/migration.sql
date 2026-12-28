CREATE TABLE "imports" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid(),
	"project_id" text NOT NULL,
	"repo" text NOT NULL,
	"status" text DEFAULT 'reading' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "plan" jsonb;--> statement-breakpoint
CREATE INDEX "imports_project_id_index" ON "imports" ("project_id");--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE;
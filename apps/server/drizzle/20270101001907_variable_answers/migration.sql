ALTER TABLE "variable_scans" ADD COLUMN "required" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "variable_scans" ADD COLUMN "answer" jsonb;
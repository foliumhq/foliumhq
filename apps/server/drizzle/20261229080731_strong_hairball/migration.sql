ALTER TABLE "deployments" ADD COLUMN "start_command" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "start_command" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "health_path" text;
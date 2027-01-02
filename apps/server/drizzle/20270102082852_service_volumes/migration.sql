ALTER TABLE "deployments" ADD COLUMN "volume" jsonb;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "is_volume_file" boolean DEFAULT false NOT NULL;
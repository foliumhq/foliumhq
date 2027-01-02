ALTER TABLE "public_ports" ADD COLUMN "login" text;--> statement-breakpoint
ALTER TABLE "public_ports" ADD COLUMN "password" text;--> statement-breakpoint
ALTER TABLE "public_ports" ADD COLUMN "allowed_ips" text[] DEFAULT '{}'::text[] NOT NULL;
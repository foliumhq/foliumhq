CREATE TABLE "github_apps" (
	"client_id" text PRIMARY KEY,
	"encrypted_credentials" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github_deliveries" (
	"id" text PRIMARY KEY,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "repo_id" bigint;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "deploys_on_push" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "user_id" text;--> statement-breakpoint
CREATE INDEX "services_repo_id_index" ON "services" ("repo_id");--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;
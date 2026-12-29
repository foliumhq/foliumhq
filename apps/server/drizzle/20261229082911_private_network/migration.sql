ALTER TABLE "deployments" ADD COLUMN "private_host" integer;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "local_address" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "mesh_key" text;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "mesh_number" integer GENERATED ALWAYS AS IDENTITY (sequence name "servers_mesh_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "private_network" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_private_network_unique" UNIQUE("organization_id","private_network");
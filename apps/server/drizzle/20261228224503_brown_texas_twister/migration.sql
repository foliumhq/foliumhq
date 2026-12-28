ALTER TABLE "deployments" ADD COLUMN "port" integer;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "column" SET DATA TYPE double precision USING "column"::double precision;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "row" SET DATA TYPE double precision USING "row"::double precision;
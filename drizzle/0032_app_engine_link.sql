ALTER TABLE "apps" ADD COLUMN "engine_slug" text;--> statement-breakpoint
ALTER TABLE "apps" ADD CONSTRAINT "apps_engine_slug_unique" UNIQUE("engine_slug");
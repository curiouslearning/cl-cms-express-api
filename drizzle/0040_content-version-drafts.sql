ALTER TABLE "app_content_versions" ADD COLUMN "draft_status" text;--> statement-breakpoint
ALTER TABLE "app_content_versions" ADD COLUMN "reviewed_by" text;--> statement-breakpoint
ALTER TABLE "app_content_versions" ADD COLUMN "reviewed_at" timestamp (3) with time zone;
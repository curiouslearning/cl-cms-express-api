ALTER TABLE "content_items" ADD COLUMN "sha256" text;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "uploaded_role" text;--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "provenance" json;
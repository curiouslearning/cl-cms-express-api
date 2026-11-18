ALTER TABLE "content_items" ADD COLUMN "pack_bytes" bigint;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "pack_file_count" integer;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "icon_bytes" integer;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "icon_sha256" text;
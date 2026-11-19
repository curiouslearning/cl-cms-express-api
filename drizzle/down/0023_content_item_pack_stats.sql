-- Down of 0023_content_item_pack_stats: the extracted pack's size and file count and the content-store icon's size and
-- SHA-256 (spec 028). Rolling back past 0023 after an upload needs --allow-data-loss; the packs and icons stay in the
-- content bucket, and the values can be recomputed from them (CLT-205 backfill).
-- guard: column content_items.pack_bytes
-- guard: column content_items.pack_file_count
-- guard: column content_items.icon_bytes
-- guard: column content_items.icon_sha256
ALTER TABLE "content_items" DROP COLUMN "pack_bytes";
--> statement-breakpoint
ALTER TABLE "content_items" DROP COLUMN "pack_file_count";
--> statement-breakpoint
ALTER TABLE "content_items" DROP COLUMN "icon_bytes";
--> statement-breakpoint
ALTER TABLE "content_items" DROP COLUMN "icon_sha256";

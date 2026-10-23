-- Down of 0005_content_items: the logical-key index goes with content_items.
-- guard: table content_item_versions
-- guard: table content_items
DROP TABLE "content_items";
--> statement-breakpoint
DROP TABLE "content_item_versions";

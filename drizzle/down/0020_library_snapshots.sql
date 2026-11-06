-- Down of 0020_library_snapshots: the library's snapshots and their items (spec 019). Snapshots are append-only records of
-- the library at a moment; once any exist a rollback past 0020 needs --allow-data-loss (new ones can be taken again).
-- guard: table library_snapshots
-- guard: table library_snapshot_items
DROP TRIGGER "library_snapshot_items_immutable" ON "library_snapshot_items";
--> statement-breakpoint
DROP TRIGGER "library_snapshots_immutable" ON "library_snapshots";
--> statement-breakpoint
DROP FUNCTION "library_snapshots_immutable"();
--> statement-breakpoint
DROP TABLE "library_snapshot_items";
--> statement-breakpoint
DROP TABLE "library_snapshots";

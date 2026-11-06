-- Down of 0020_library_snapshots: the library's snapshots and their items (spec 019). Snapshots are append-only records of
-- the library at a moment; once any exist a rollback past 0020 needs --allow-data-loss (new ones can be taken again).
-- guard: table library_snapshots
-- guard: table library_snapshot_items
DROP TABLE "library_snapshot_items";
--> statement-breakpoint
DROP TABLE "library_snapshots";

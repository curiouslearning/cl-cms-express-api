-- Down of 0036_game-manifests (#121): manifests, their games with pinned versions, and the manifest record of each
-- revision. After a forced down the previous image publishes from the app-list overrides, kept in step (research R8).
-- guard: column revisions.manifests
-- guard: table game_manifest_entries
-- guard: table game_manifests
ALTER TABLE "revisions" DROP COLUMN "manifests";
--> statement-breakpoint
DROP TABLE "game_manifest_entries";
--> statement-breakpoint
DROP TABLE "game_manifests";

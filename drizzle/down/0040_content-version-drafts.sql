-- Down of 0040_content-version-drafts (Git Issue #120): a content version written with a bearer token is a draft that a
-- signed-in editor accepts or discards. Without these columns every draft would read as a live version, so the
-- rollback is refused once any draft has been written, pending or reviewed. With --allow-data-loss the review history
-- is lost and every draft row becomes an ordinary version, the newest of them live and served: discard the pending
-- drafts first, and expect accepted or discarded ones to count as versions again.
-- guard: column app_content_versions.reviewed_at
-- guard: column app_content_versions.reviewed_by
-- guard: column app_content_versions.draft_status
ALTER TABLE "app_content_versions" DROP COLUMN "reviewed_at";
--> statement-breakpoint
ALTER TABLE "app_content_versions" DROP COLUMN "reviewed_by";
--> statement-breakpoint
ALTER TABLE "app_content_versions" DROP COLUMN "draft_status";

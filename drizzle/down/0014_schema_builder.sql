-- Down of 0014_schema_builder: schema versions and activations, content versions and references, the active pointer
-- and the mirror sync time. The previous release does not need them, since apps.schema and app_contents.data stay
-- current (spec 017, research R15). Once this release has started, app_schema_versions holds the legacy import, so a
-- rollback past 0014 needs --allow-data-loss.
-- guard: column apps.active_schema_id
-- guard: column app_contents.synced_at
-- guard: table app_schema_versions
-- guard: table app_schema_activations
-- guard: table app_content_versions
-- guard: table app_content_references
DROP INDEX "app_schema_activations_app_idx";
--> statement-breakpoint
DROP INDEX "app_content_versions_app_schema_idx";
--> statement-breakpoint
DROP INDEX "app_content_versions_content_schema_idx";
--> statement-breakpoint
DROP INDEX "app_content_references_content_idx";
--> statement-breakpoint
DROP INDEX "app_content_references_target_idx";
--> statement-breakpoint
ALTER TABLE "apps" DROP COLUMN "active_schema_id";
--> statement-breakpoint
ALTER TABLE "app_contents" DROP COLUMN "synced_at";
--> statement-breakpoint
DROP TABLE "app_schema_versions";
--> statement-breakpoint
DROP TABLE "app_schema_activations";
--> statement-breakpoint
DROP TABLE "app_content_versions";
--> statement-breakpoint
DROP TABLE "app_content_references";

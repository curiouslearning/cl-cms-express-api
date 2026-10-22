-- Down of 0012_apps_schema_fetched_at: when each app's schema was last fetched (refetched on demand).
-- guard: column apps.schema_fetched_at
ALTER TABLE "apps" DROP COLUMN "schema_fetched_at";

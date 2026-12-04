-- Down of 0032_app_engine_link: the link from a schema app to its engine (spec 040, CLT-133). Rolling back once an
-- admin has linked an app needs --allow-data-loss; the links are then lost and must be set again after a re-deploy
-- (PATCH /api/apps/{id} with engineSlug). Dropping the column drops its unique constraint apps_engine_slug_unique.
-- guard: column apps.engine_slug
ALTER TABLE "apps" DROP COLUMN "engine_slug";

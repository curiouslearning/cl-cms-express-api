-- Down of 0024_engine_cacheable: whether devices may cache an engine's packs (spec 029, CLT-206). The guard names the
-- column's default, so the rollback needs --allow-data-loss only when an editor turned caching off for an engine. On an
-- untouched database it rolls back without the flag. Re-applying the migration makes every engine cacheable again.
-- guard: column engines.cacheable default 'true'
ALTER TABLE "engines" DROP COLUMN "cacheable";

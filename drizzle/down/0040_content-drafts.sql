-- Down of 0040_content-drafts (Git Issue #120): drafts of gameplay documents written with a bearer token, waiting for
-- a signed-in editor. Drafts are never live and the previous image never reads this table, so dropping it changes
-- nothing that is served. Once any draft has been written (pending or reviewed) the rollback needs --allow-data-loss:
-- the pending drafts and the review history of the others (who accepted or discarded what) are lost. An accepted
-- draft's live version stays in app_content_versions.
-- guard: table app_content_drafts
DROP TABLE "app_content_drafts";

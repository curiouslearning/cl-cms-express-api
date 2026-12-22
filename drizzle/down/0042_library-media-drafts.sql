-- Down of 0042_library-media-drafts (Git Issue #83): pictures and recordings of library assets written with a bearer
-- token, waiting for a signed-in editor. A draft is never served and the previous image never reads this table, so
-- dropping it changes nothing that is served. Once any media draft has been written (pending or reviewed) the rollback
-- needs --allow-data-loss: the pending drafts and who accepted or discarded the others are lost. An accepted draft's
-- file stays the asset's file; a pending draft's file stays in the store under `<asset>/drafts/`, unreferenced.
-- guard: table library_media_drafts
DROP TABLE "library_media_drafts";

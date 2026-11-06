-- Down of 0017_library_registry: the asset registry (spec 019). Its rows are written with every asset, so once the
-- library holds assets a rollback past 0017 needs --allow-data-loss (the stable keys are lost; a re-seed recreates them).
-- guard: table library_assets
DROP TABLE "library_assets";

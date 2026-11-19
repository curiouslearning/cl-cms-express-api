-- Down of 0025_language_app_overrides: editors' per-language app overrides (state, title, order; spec 029, CLT-206).
-- Rolling back past 0025 once an editor saved an override needs --allow-data-loss; a seeded database has none (the
-- fixtures are mock-only), so it rolls back without the flag.
-- guard: table language_app_overrides
DROP TABLE "language_app_overrides";

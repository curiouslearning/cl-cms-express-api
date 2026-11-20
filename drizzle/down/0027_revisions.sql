-- Down of 0027_revisions: the v2 publish attempts (spec 032, CLT-209). Once anything was published, a rollback past
-- 0027 needs --allow-data-loss; a seeded database has no revisions, so it rolls back without the flag.
-- guard: table revisions
DROP TABLE "revisions";

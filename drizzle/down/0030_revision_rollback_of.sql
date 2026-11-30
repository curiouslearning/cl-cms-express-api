-- Down of 0030_revision_rollback_of: which revision a rollback put back (spec 036, CLT-220). Rolling back loses it, so a
-- rollback past 0030 needs --allow-data-loss once a rollback has been made; the restored files stay in the bucket.
-- guard: column revisions.rollback_of
ALTER TABLE "revisions" DROP COLUMN "rollback_of";

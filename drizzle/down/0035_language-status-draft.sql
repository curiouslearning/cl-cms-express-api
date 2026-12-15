-- Down of 0035_language-status-draft (Git Issue #73): a language row written without a status reads active again.
-- Only the column default changes; every language keeps its status, so it never needs --allow-data-loss.
ALTER TABLE "languages" ALTER COLUMN "status" SET DEFAULT 'active';

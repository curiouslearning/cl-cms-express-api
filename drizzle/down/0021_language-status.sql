-- Down of 0021_language-status: a language's status, script and direction (spec 020, CLT-122). The columns are never
-- null, so a rollback with languages present needs --allow-data-loss: the status, script and direction chosen by editors
-- are lost, and every language reads as active, Latin, left to right again when the migration is re-applied.
-- guard: column languages.status
-- guard: column languages.script
-- guard: column languages.direction
ALTER TABLE "languages" DROP COLUMN "direction";
--> statement-breakpoint
ALTER TABLE "languages" DROP COLUMN "script";
--> statement-breakpoint
ALTER TABLE "languages" DROP COLUMN "status";

-- Down of 0021_language-status: a language's status, script and direction (spec 020, CLT-122). Each guard names the
-- column's default, so the rollback needs --allow-data-loss only when an editor changed a language's status, script or
-- direction (a draft or retired language, a script other than Latin, a right-to-left language). On an untouched database
-- it rolls back without the flag. Re-applying the migration reads every language as active, Latin, left to right.
-- guard: column languages.status default 'active'
-- guard: column languages.script default 'Latin'
-- guard: column languages.direction default 'ltr'
ALTER TABLE "languages" DROP COLUMN "direction";
--> statement-breakpoint
ALTER TABLE "languages" DROP COLUMN "script";
--> statement-breakpoint
ALTER TABLE "languages" DROP COLUMN "status";

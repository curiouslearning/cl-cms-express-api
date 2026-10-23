-- Down of 0013_session-profile: the profile copied from Firebase at sign-in (restored at the next sign-in).
-- guard: column sessions.picture
-- guard: column sessions.name
ALTER TABLE "sessions" DROP COLUMN "picture";
--> statement-breakpoint
ALTER TABLE "sessions" DROP COLUMN "name";

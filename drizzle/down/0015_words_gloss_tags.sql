-- Down of 0015_words_gloss_tags: the gloss and tags of words (spec 019). Rolling back loses them, so a rollback past
-- 0015 needs --allow-data-loss once a word has either.
-- guard: column words.gloss
-- guard: column words.tags
ALTER TABLE "words" DROP COLUMN "gloss";
--> statement-breakpoint
ALTER TABLE "words" DROP COLUMN "tags";

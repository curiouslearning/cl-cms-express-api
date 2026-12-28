-- Down of 0045_user-review-languages (Git Issue #61): the languages an outside reviewer covers. The column is null for
-- staff and never null for a reviewer (an empty list when none was given), so the guard asks for --allow-data-loss as
-- long as any reviewer is stored, removed ones included. The previous image does not know the reviewer roles and
-- would let a reviewer read what every signed-in person reads: remove every reviewer (or give them a staff role)
-- before going back to it, whether or not the schema is rolled back.
-- guard: column users.review_languages
ALTER TABLE "users" DROP COLUMN "review_languages";

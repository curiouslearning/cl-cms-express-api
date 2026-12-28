-- Down of 0045_user-review-languages (Git Issue #61): the languages an outside reviewer covers. The column is null for
-- staff and never null for a reviewer (an empty list when none was given), so the guard asks for --allow-data-loss as
-- long as any reviewer is stored, removed ones included. An image from before the reviewer roles
-- treats a stored reviewer as an editor, who can create an edit token and change content. A rollback starts that image
-- before this file runs, so the guard does not protect: REVIEWERS_ENABLED stays off until the previous release knows the
-- roles, and any stored reviewer is removed (or given a staff role) before going back.
-- guard: column users.review_languages
ALTER TABLE "users" DROP COLUMN "review_languages";

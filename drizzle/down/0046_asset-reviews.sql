-- Down of 0046_asset-reviews (Git Issue #40): the review states and comments of library assets and their recordings.
-- Nothing that is served or published reads them and the previous image never reads this table, so dropping it changes
-- nothing that is served. Once any review has been written the rollback needs --allow-data-loss: every state, comment and
-- who set it are lost.
-- guard: table library_reviews
DROP TABLE "library_reviews";

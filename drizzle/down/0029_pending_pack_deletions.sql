-- Down of 0029_pending_pack_deletions: deleted pack versions whose public files are not all deleted yet (spec 035,
-- CLT-213). Rolling back while some are pending needs --allow-data-loss; their public files then stay in the content
-- bucket until someone deletes static/packs/<id>/ and static/icons/<id>.png by hand.
-- guard: table pending_pack_deletions
DROP TABLE "pending_pack_deletions";

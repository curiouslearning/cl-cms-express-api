-- Down of 0051_build-provenance (Git Issue #58): an upload's checksum and the role it was made with, and what each
-- Publish was made from. Rolling back past 0051 after an upload or a Publish needs --allow-data-loss: the checksum can be
-- worked out again from the stored ZIP, the role and the review states of a Publish cannot. The library snapshots stay.
-- guard: column content_items.sha256
-- guard: column content_items.uploaded_role
-- guard: column revisions.provenance
ALTER TABLE "revisions" DROP COLUMN "provenance";
--> statement-breakpoint
ALTER TABLE "content_items" DROP COLUMN "uploaded_role";
--> statement-breakpoint
ALTER TABLE "content_items" DROP COLUMN "sha256";

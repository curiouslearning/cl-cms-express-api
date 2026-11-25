CREATE TABLE "pending_pack_deletions" (
	"item_id" text PRIMARY KEY NOT NULL,
	"deleted_by" text NOT NULL,
	"deleted_at" timestamp (3) with time zone NOT NULL
);

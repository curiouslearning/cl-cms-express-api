CREATE TABLE "upload_claims" (
	"key" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"claimed_at" timestamp (3) with time zone NOT NULL,
	"item_id" text,
	"fingerprint" text
);

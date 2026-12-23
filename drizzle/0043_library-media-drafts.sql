CREATE TABLE "library_media_drafts" (
	"id" text PRIMARY KEY NOT NULL,
	"asset_id" text NOT NULL,
	"asset_type" text NOT NULL,
	"field" text NOT NULL,
	"sound_id" text,
	"slot" text NOT NULL,
	"language_code" text NOT NULL,
	"object_key" text NOT NULL,
	"content_type" text NOT NULL,
	"fingerprint" text NOT NULL,
	"bytes" integer NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp (3) with time zone,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "library_media_drafts_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "library_media_drafts_one_pending" ON "library_media_drafts" USING btree ("slot") WHERE "library_media_drafts"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "library_media_drafts_asset_idx" ON "library_media_drafts" USING btree ("asset_id","seq");
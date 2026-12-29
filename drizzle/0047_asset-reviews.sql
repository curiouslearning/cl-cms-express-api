CREATE TABLE "library_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"asset_id" text NOT NULL,
	"language_code" text NOT NULL,
	"audio_version_id" text,
	"state" text,
	"comment" text,
	"content_fingerprint" text,
	"via" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "library_reviews_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE INDEX "library_reviews_asset_idx" ON "library_reviews" USING btree ("asset_id","seq");--> statement-breakpoint
CREATE INDEX "library_reviews_language_idx" ON "library_reviews" USING btree ("language_code");
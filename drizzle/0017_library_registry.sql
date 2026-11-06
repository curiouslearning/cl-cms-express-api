CREATE TABLE "library_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"asset_type" text NOT NULL,
	"key" text NOT NULL,
	"text" text NOT NULL,
	"content_fingerprint" text NOT NULL,
	"audio_fingerprint" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"retired_at" timestamp (3) with time zone,
	CONSTRAINT "library_assets_language_key_unique" UNIQUE("language_code","key")
);
--> statement-breakpoint
CREATE INDEX "library_assets_language_type_idx" ON "library_assets" USING btree ("language_code","asset_type");
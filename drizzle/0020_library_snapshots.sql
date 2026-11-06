CREATE TABLE "library_snapshot_items" (
	"snapshot_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"asset_type" text NOT NULL,
	"key" text NOT NULL,
	"text" text NOT NULL,
	"content_fingerprint" text NOT NULL,
	"audio_fingerprint" text,
	CONSTRAINT "library_snapshot_items_snapshot_id_asset_id_pk" PRIMARY KEY("snapshot_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "library_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"day" text NOT NULL,
	"n" integer NOT NULL,
	"digest" text NOT NULL,
	"asset_count" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "library_snapshots_language_day_n_unique" UNIQUE("language_code","day","n")
);
--> statement-breakpoint
CREATE INDEX "library_snapshot_items_asset_idx" ON "library_snapshot_items" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "library_snapshots_language_created_idx" ON "library_snapshots" USING btree ("language_code","created_at");
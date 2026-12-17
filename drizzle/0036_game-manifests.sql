CREATE TABLE "game_manifest_entries" (
	"manifest_id" text NOT NULL,
	"app_key" text NOT NULL,
	"engine_slug" text NOT NULL,
	"book_slug" text DEFAULT '' NOT NULL,
	"position" integer NOT NULL,
	"engine_item_id" text,
	"core_item_id" text,
	"lang_item_id" text NOT NULL,
	"title" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"updated_by" text NOT NULL,
	CONSTRAINT "game_manifest_entries_manifest_id_app_key_pk" PRIMARY KEY("manifest_id","app_key")
);
--> statement-breakpoint
CREATE TABLE "game_manifests" (
	"id" text PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"lang_code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"updated_by" text NOT NULL,
	"seq" bigserial NOT NULL,
	CONSTRAINT "game_manifests_purpose_check" CHECK ("game_manifests"."purpose" in ('language', 'study', 'pilot', 'other'))
);
--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "manifests" json;--> statement-breakpoint
CREATE INDEX "game_manifest_entries_engine_item" ON "game_manifest_entries" USING btree ("engine_item_id");--> statement-breakpoint
CREATE INDEX "game_manifest_entries_core_item" ON "game_manifest_entries" USING btree ("core_item_id");--> statement-breakpoint
CREATE INDEX "game_manifest_entries_lang_item" ON "game_manifest_entries" USING btree ("lang_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "game_manifests_one_language_manifest" ON "game_manifests" USING btree ("lang_code") WHERE "game_manifests"."purpose" = 'language';--> statement-breakpoint
CREATE INDEX "game_manifests_lang_code" ON "game_manifests" USING btree ("lang_code");
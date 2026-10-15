CREATE TABLE "content_item_versions" (
	"kind" text NOT NULL,
	"engine_slug" text NOT NULL,
	"book_slug" text NOT NULL,
	"lang_code" text NOT NULL,
	"last_version" integer NOT NULL,
	CONSTRAINT "content_item_versions_kind_engine_slug_book_slug_lang_code_pk" PRIMARY KEY("kind","engine_slug","book_slug","lang_code")
);
--> statement-breakpoint
CREATE TABLE "content_items" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"engine_slug" text NOT NULL,
	"book_slug" text NOT NULL,
	"lang_code" text NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"filename" text NOT NULL,
	"size" bigint NOT NULL,
	"storage_key" text NOT NULL,
	"icon_storage_key" text,
	"version_notes" text NOT NULL,
	"uploaded_by" text,
	"promoted_by" text,
	"promoted_at" timestamp (3) with time zone,
	"demoted_by" text,
	"demoted_at" timestamp (3) with time zone,
	"last_promoted_by" text,
	"last_promoted_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"seq" bigserial NOT NULL
);
--> statement-breakpoint
CREATE INDEX "content_items_logical_key_idx" ON "content_items" USING btree ("kind","engine_slug","book_slug","lang_code");
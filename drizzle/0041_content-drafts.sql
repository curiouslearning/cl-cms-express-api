CREATE TABLE "app_content_drafts" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"app_id" text NOT NULL,
	"schema_id" text NOT NULL,
	"schema_version" text NOT NULL,
	"data" json NOT NULL,
	"has_references" boolean NOT NULL,
	"source" text NOT NULL,
	"based_on_version_id" text,
	"name" text,
	"lang_code" text,
	"status" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp (3) with time zone,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "app_content_drafts_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "app_content_drafts_one_pending" ON "app_content_drafts" USING btree ("content_id","schema_id") WHERE "app_content_drafts"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "app_content_drafts_content_idx" ON "app_content_drafts" USING btree ("content_id","seq");--> statement-breakpoint
CREATE INDEX "app_content_drafts_app_idx" ON "app_content_drafts" USING btree ("app_id");
CREATE TABLE "app_schema_proposals" (
	"app_id" text PRIMARY KEY NOT NULL,
	"content_item_id" text NOT NULL,
	"engine_slug" text NOT NULL,
	"definition" json NOT NULL,
	"warnings" json NOT NULL,
	"uploaded_by" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);

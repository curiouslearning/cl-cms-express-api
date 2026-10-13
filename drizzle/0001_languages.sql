CREATE TABLE "languages" (
	"code" text PRIMARY KEY NOT NULL,
	"tag_id" text NOT NULL,
	"display_name" text NOT NULL,
	"display_name_native" text NOT NULL,
	"language_in_english_name" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);

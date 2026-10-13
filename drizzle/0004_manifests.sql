CREATE TABLE "manifests" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"lang_code" text NOT NULL,
	"display_name" text NOT NULL,
	"display_name_native" text NOT NULL,
	"description" text NOT NULL,
	"enabled" boolean NOT NULL,
	"entries" json NOT NULL,
	"updated_by" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"seq" bigserial NOT NULL
);

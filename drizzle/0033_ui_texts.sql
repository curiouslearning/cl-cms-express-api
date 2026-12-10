CREATE TABLE "ui_texts" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"ui_key" text NOT NULL,
	"text" text NOT NULL,
	"position" integer,
	"source_text" text,
	"approved_at" timestamp (3) with time zone,
	"approved_by" text,
	"audio_key" text,
	"audio_type" text,
	"audio_fingerprint" text,
	"audio_bytes" integer,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "ui_texts_language_key_unique" UNIQUE("language_code","ui_key")
);

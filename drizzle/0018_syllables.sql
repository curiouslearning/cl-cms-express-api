CREATE TABLE "syllables" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"text" text NOT NULL,
	"audio_key" text,
	"audio_type" text,
	"audio_fingerprint" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "syllables_language_text_unique" UNIQUE("language_code","text")
);

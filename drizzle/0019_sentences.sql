CREATE TABLE "sentences" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"text" text NOT NULL,
	"gloss" text,
	"audio_key" text,
	"audio_type" text,
	"audio_fingerprint" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "sentences_language_text_unique" UNIQUE("language_code","text")
);

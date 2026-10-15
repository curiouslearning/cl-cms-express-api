CREATE TABLE "grapheme_sounds" (
	"id" text PRIMARY KEY NOT NULL,
	"grapheme_id" text NOT NULL,
	"phoneme_id" text NOT NULL,
	"audio_key" text,
	"audio_type" text,
	"sort_order" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "grapheme_sounds_grapheme_phoneme_unique" UNIQUE("grapheme_id","phoneme_id")
);
--> statement-breakpoint
CREATE TABLE "graphemes" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"text" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"image_key" text,
	"image_type" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "graphemes_language_text_unique" UNIQUE("language_code","text")
);
--> statement-breakpoint
CREATE TABLE "phonemes" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"label" text NOT NULL,
	"ipa" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "phonemes_language_label_unique" UNIQUE("language_code","label")
);
--> statement-breakpoint
CREATE TABLE "word_segments" (
	"word_id" text NOT NULL,
	"position" integer NOT NULL,
	"sound_id" text NOT NULL,
	CONSTRAINT "word_segments_word_id_position_pk" PRIMARY KEY("word_id","position")
);
--> statement-breakpoint
CREATE TABLE "words" (
	"id" text PRIMARY KEY NOT NULL,
	"language_code" text NOT NULL,
	"text" text NOT NULL,
	"audio_key" text,
	"audio_type" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "words_language_text_unique" UNIQUE("language_code","text")
);
--> statement-breakpoint
CREATE INDEX "grapheme_sounds_phoneme_id_idx" ON "grapheme_sounds" USING btree ("phoneme_id");--> statement-breakpoint
CREATE INDEX "word_segments_sound_id_idx" ON "word_segments" USING btree ("sound_id");
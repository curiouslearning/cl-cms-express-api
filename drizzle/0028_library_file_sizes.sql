ALTER TABLE "grapheme_sounds" ADD COLUMN "audio_bytes" integer;--> statement-breakpoint
ALTER TABLE "graphemes" ADD COLUMN "image_bytes" integer;--> statement-breakpoint
ALTER TABLE "sentences" ADD COLUMN "audio_bytes" integer;--> statement-breakpoint
ALTER TABLE "syllables" ADD COLUMN "audio_bytes" integer;--> statement-breakpoint
ALTER TABLE "words" ADD COLUMN "audio_bytes" integer;
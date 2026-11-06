ALTER TABLE "grapheme_sounds" ADD COLUMN "audio_fingerprint" text;--> statement-breakpoint
ALTER TABLE "graphemes" ADD COLUMN "image_fingerprint" text;--> statement-breakpoint
ALTER TABLE "words" ADD COLUMN "audio_fingerprint" text;
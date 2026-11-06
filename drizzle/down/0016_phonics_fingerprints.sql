-- Down of 0016_phonics_fingerprints: the stored audio and image fingerprints (spec 019). They are derived from the
-- stored files and rewritten on the next upload, so losing them loses no source data; a guarded column holding
-- values still needs --allow-data-loss.
-- guard: column words.audio_fingerprint
-- guard: column grapheme_sounds.audio_fingerprint
-- guard: column graphemes.image_fingerprint
ALTER TABLE "words" DROP COLUMN "audio_fingerprint";
--> statement-breakpoint
ALTER TABLE "grapheme_sounds" DROP COLUMN "audio_fingerprint";
--> statement-breakpoint
ALTER TABLE "graphemes" DROP COLUMN "image_fingerprint";

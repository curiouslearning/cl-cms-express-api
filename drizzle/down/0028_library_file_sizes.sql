-- Down of 0028_library_file_sizes: the byte size of each stored library file (CLT-130). Rolling back past 0028 after a
-- file is uploaded needs --allow-data-loss. The files stay in the object store, but nothing fills the sizes in again:
-- only uploading each file again stores its size (no fill command yet, PIN P3).
-- guard: column grapheme_sounds.audio_bytes
-- guard: column graphemes.image_bytes
-- guard: column sentences.audio_bytes
-- guard: column syllables.audio_bytes
-- guard: column words.audio_bytes
ALTER TABLE "grapheme_sounds" DROP COLUMN "audio_bytes";
--> statement-breakpoint
ALTER TABLE "graphemes" DROP COLUMN "image_bytes";
--> statement-breakpoint
ALTER TABLE "sentences" DROP COLUMN "audio_bytes";
--> statement-breakpoint
ALTER TABLE "syllables" DROP COLUMN "audio_bytes";
--> statement-breakpoint
ALTER TABLE "words" DROP COLUMN "audio_bytes";

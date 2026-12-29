-- Down of 0045_audio-versions (Git Issue #39): the numbered recordings of the library assets, what each grapheme's audio
-- fingerprint was made of, and the note a sender wrote with a recording. The assets' own rows still say which file is
-- served, so dropping these changes nothing that is served. The up makes version 1 of every recording it finds, so where
-- any recording exists the rollback needs --allow-data-loss: who uploaded what and when, the notes and the numbers are
-- lost. The files of earlier versions stay in the store, unreferenced. The fingerprints the up filled in stay (the
-- previous image derives the same values).
-- guard: table library_audio_versions
-- guard: table library_grapheme_audio
-- guard: column library_media_drafts.note
DROP TABLE "library_audio_versions";--> statement-breakpoint
DROP TABLE "library_grapheme_audio";--> statement-breakpoint
ALTER TABLE "library_media_drafts" DROP COLUMN "note";

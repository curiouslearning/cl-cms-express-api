CREATE TABLE "library_audio_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"asset_id" text NOT NULL,
	"asset_type" text NOT NULL,
	"sound_id" text,
	"slot" text NOT NULL,
	"language_code" text NOT NULL,
	"version" integer NOT NULL,
	"object_key" text NOT NULL,
	"content_type" text NOT NULL,
	"fingerprint" text NOT NULL,
	"bytes" integer,
	"note" text,
	"uploaded_at" timestamp (3) with time zone,
	"uploaded_by" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "library_audio_versions_slot_version_unique" UNIQUE("slot","version"),
	CONSTRAINT "library_audio_versions_slot_fingerprint_unique" UNIQUE("slot","fingerprint")
);
--> statement-breakpoint
CREATE TABLE "library_grapheme_audio" (
	"fingerprint" text PRIMARY KEY NOT NULL,
	"grapheme_id" text NOT NULL,
	"language_code" text NOT NULL,
	"sounds" json NOT NULL
);
--> statement-breakpoint
ALTER TABLE "library_media_drafts" ADD COLUMN "note" text;--> statement-breakpoint
CREATE INDEX "library_audio_versions_asset_idx" ON "library_audio_versions" USING btree ("asset_id");--> statement-breakpoint
-- A recording stored before fingerprints existed gets the one the code derived for it until now (`legacyFileFingerprint`),
-- so that its version keeps it whatever is edited later.
UPDATE "grapheme_sounds" SET "audio_fingerprint" = encode(sha256(convert_to('legacy|' || "audio_key" || '|' || coalesce("audio_type", '') || '|' || to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'UTF8')), 'hex') WHERE "audio_key" IS NOT NULL AND "audio_fingerprint" IS NULL;--> statement-breakpoint
UPDATE "words" SET "audio_fingerprint" = encode(sha256(convert_to('legacy|' || "audio_key" || '|' || coalesce("audio_type", '') || '|' || to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'UTF8')), 'hex') WHERE "audio_key" IS NOT NULL AND "audio_fingerprint" IS NULL;--> statement-breakpoint
UPDATE "syllables" SET "audio_fingerprint" = encode(sha256(convert_to('legacy|' || "audio_key" || '|' || coalesce("audio_type", '') || '|' || to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'UTF8')), 'hex') WHERE "audio_key" IS NOT NULL AND "audio_fingerprint" IS NULL;--> statement-breakpoint
UPDATE "sentences" SET "audio_fingerprint" = encode(sha256(convert_to('legacy|' || "audio_key" || '|' || coalesce("audio_type", '') || '|' || to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'UTF8')), 'hex') WHERE "audio_key" IS NOT NULL AND "audio_fingerprint" IS NULL;--> statement-breakpoint
-- Every recording served today is version 1. Its uploader is known only when it came from an accepted draft (#83).
INSERT INTO "library_audio_versions" ("id", "asset_id", "asset_type", "sound_id", "slot", "language_code", "version", "object_key", "content_type", "fingerprint", "bytes", "uploaded_at", "uploaded_by", "created_at")
SELECT gen_random_uuid()::text, r."asset_id", r."asset_type", r."sound_id", r."asset_id" || ':audio' || coalesce(':' || r."sound_id", ''), r."language_code", 1, r."audio_key", coalesce(r."audio_type", 'application/octet-stream'), r."audio_fingerprint", r."audio_bytes", d."created_at", d."created_by", now()
FROM (
	SELECT g."id" AS "asset_id", 'grapheme' AS "asset_type", s."id" AS "sound_id", g."language_code", s."audio_key", s."audio_type", s."audio_fingerprint", s."audio_bytes" FROM "grapheme_sounds" s JOIN "graphemes" g ON g."id" = s."grapheme_id"
	UNION ALL SELECT "id", 'word', NULL, "language_code", "audio_key", "audio_type", "audio_fingerprint", "audio_bytes" FROM "words"
	UNION ALL SELECT "id", 'syllable', NULL, "language_code", "audio_key", "audio_type", "audio_fingerprint", "audio_bytes" FROM "syllables"
	UNION ALL SELECT "id", 'sentence', NULL, "language_code", "audio_key", "audio_type", "audio_fingerprint", "audio_bytes" FROM "sentences"
) r
LEFT JOIN LATERAL (SELECT "created_at", "created_by" FROM "library_media_drafts" WHERE "status" = 'accepted' AND "object_key" = r."audio_key" ORDER BY "seq" DESC LIMIT 1) d ON true
WHERE r."audio_key" IS NOT NULL;--> statement-breakpoint
-- What each grapheme's audio fingerprint is made of today, so that the snapshots that hold it lead to the versions.
INSERT INTO "library_grapheme_audio" ("fingerprint", "grapheme_id", "language_code", "sounds")
SELECT a."audio_fingerprint", a."id", a."language_code", json_agg(json_build_object('soundId', s."id", 'fingerprint', s."audio_fingerprint") ORDER BY s."sort_order", s."created_at", s."id")
FROM "library_assets" a JOIN "grapheme_sounds" s ON s."grapheme_id" = a."id" AND s."audio_key" IS NOT NULL
WHERE a."asset_type" = 'grapheme' AND a."retired_at" IS NULL AND a."audio_fingerprint" IS NOT NULL
GROUP BY a."id"
ON CONFLICT DO NOTHING;

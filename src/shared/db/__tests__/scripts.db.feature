Feature: Database scripts (npm run db:migrate, db:seed, db:reset, db:status, db:rollback)
  The scripts create the schema from the committed migrations, load the fixtures, and return a local database to
  its freshly seeded state, without Docker and without superuser rights. Each scenario uses its own empty database.

  Background:
    Given an empty local database

  Scenario: Migrate then seed an empty database, then run both again: nothing changes
    When I run "migrate"
    And I run "seed"
    Then every table should hold its fixtures
    And I remember the contents of the database
    When I run "migrate"
    And I run "seed"
    Then the database should hold exactly the remembered contents
    And every migration should be recorded once

  Scenario: Seeding keeps what a developer changed
    Given the database is migrated and seeded
    When the language "es" is renamed "Castellano" in the database
    And I run "seed"
    Then the language "es" should still be named "Castellano"

  Scenario: Reset returns an edited database to the freshly seeded state
    Given the database is migrated and seeded
    And I remember the contents of the database
    When the language "es" is renamed "Castellano" in the database
    And the engine "ftm" is deleted from the database
    And an extra table is created in the database
    And I run "reset"
    Then the database should hold exactly the remembered contents
    And the extra table should be gone
    And every migration should be recorded once

  Scenario: Each script reports what it did
    When I run "migrate"
    Then it should report "db:migrate: done" and the database name without its password

  Scenario Outline: Seed and reset refuse a database that is not on this machine
    When I run "<command>" against "postgres://cms:s3cret@db.example.org:5432/cms"
    Then it should fail with "db:<command> only runs against a local database"
    And the message should not contain "s3cret"

    Examples:
      | command  |
      | seed     |
      | reset    |
      | seed:ftm |

  Scenario: A missing DATABASE_URL is named
    When I run "migrate" without a DATABASE_URL
    Then it should fail with "DATABASE_URL"

  Scenario: An unknown command is refused with the usage
    When I run "drop-everything"
    Then it should fail with "usage: db <migrate|seed|reset|seed:ftm|status|rollback|register-library|backfill-packs|copy-export|copy-load|copy-verify>"

  Scenario: Reset also removes the local phonics and library files and keeps every other file (spec 009, spec 019, Git Issue #43)
    Given the database is migrated and seeded
    And a local object store directory holding "graphemes/g1/image.png", "words/w1/audio.mp3", "syllables/s1/audio.mp3", "sentences/t1/audio.ogg", "ui-texts/u1/audio.mp3" and "content/keep.zip"
    When I run "reset" with that object store directory
    Then the object store directory should not hold "graphemes/g1/image.png"
    And the object store directory should not hold "words/w1/audio.mp3"
    And the object store directory should not hold "syllables/s1/audio.mp3"
    And the object store directory should not hold "sentences/t1/audio.ogg"
    And the object store directory should not hold "ui-texts/u1/audio.mp3"
    And the object store directory should hold "content/keep.zip"
    And the report should mention "removed the phonics and library files"

  Scenario: Reset never touches a GCS bucket (spec 009)
    Given the database is migrated and seeded
    When I run "reset" with the GCS driver and the bucket "cl-cms-files-test"
    Then the report should mention "GCS bucket cl-cms-files-test left as it is"

  Scenario: The FTM seeder loads tiles, words and audio, and a second run changes nothing (spec 009)
    Given the database is migrated and seeded
    And an empty local object store directory
    When I run "seed:ftm" with the FTM fixture folder and that object store directory
    Then the report should mention "tiles: 6 (created 1 graphemes, 1 phonemes, 1 sounds; attached 5 sound audio files)"
    And the report should mention "words: 2 (created 2; attached 1 word audio files)"
    And the report should mention "missing audio (2): audios/q.mp3, audios/shot.mp3"
    And the table "graphemes" should hold 27 rows
    And the table "words" should hold 2 rows
    And the table "word_segments" should hold 6 rows
    And the object store directory should hold one recording in "words/{cat}/audio"
    And I remember the contents of the database and of the object store directory
    When I run "seed:ftm" with the FTM fixture folder and that object store directory
    Then the report should mention "created 0 graphemes, 0 phonemes, 0 sounds; attached 0 sound audio files"
    And the database and the object store directory should hold exactly the remembered contents

  Scenario: The FTM seeder names a missing source folder (spec 009)
    Given the database is migrated and seeded
    When I run "seed:ftm" with the FTM source folder "does/not/exist"
    Then it should fail with "FTM_SOURCE_DIR"

  Scenario: Migrate marks the database with CMS_DEPLOYMENT (spec 015 T004)
    When I run "migrate" with CMS_DEPLOYMENT "test"
    Then the database should be marked as the deployment "test"

  Scenario: A database without a marker can be seeded through a tunnel-shaped URL (spec 015 T004)
    Given the database is migrated and seeded
    When I run "seed" through a tunnel-shaped URL to it
    Then it should not have failed

  Scenario Outline: A marked database refuses seed and reset, even through a tunnel-shaped URL (spec 015 T004)
    Given the database is migrated and seeded
    And the database is marked as the deployment "test"
    And I remember the contents of the database
    When I run "<command>" through a tunnel-shaped URL to it
    Then it should fail with "db:<command> refuses a database marked as the deployment"
    And the database should hold exactly the remembered contents

    Examples:
      | command |
      | seed    |
      | reset   |

  Scenario: A marked database refuses the FTM seeder through a tunnel-shaped URL, its files untouched (spec 015 T012)
    Given the database is migrated and seeded
    And the database is marked as the deployment "test"
    And an empty local object store directory
    And I remember the contents of the database
    When I run "seed:ftm" with the FTM fixture folder and that object store directory through a tunnel-shaped URL
    Then it should fail with "db:seed:ftm refuses a database marked as the deployment"
    And the database should hold exactly the remembered contents
    And the object store directory should be empty

  Scenario: Concurrent marks (migrate and the API's start-up at once) all succeed and leave one row (spec 015 T013)
    When 8 clients mark the database as the deployment "test" at the same time
    Then every mark should have succeeded
    And the database should be marked as the deployment "test"
    And the marker table should hold 1 row

  Scenario: Status names the head of an empty and of a migrated database (spec 016)
    When I run "status"
    Then the report should mention "head: none"
    And the report should mention "deployment: none"
    When I run "migrate"
    And I run "status"
    Then the report should mention "head: 0050_build-provenance"
    And the report should mention "pending: none"

  Scenario: Rollback through the db command, then migrate applies the migrations again (spec 016)
    Given the database is migrated and seeded
    When I run "rollback" with the arguments "--to 0011_apps --allow-data-loss"
    Then the report should mention "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link, 0031_user_ids, 0030_revision_rollback_of, 0029_pending_pack_deletions, 0028_library_file_sizes, 0027_revisions, 0026_requirements, 0025_language_app_overrides, 0024_engine_cacheable, 0023_content_item_pack_stats, 0022_mcp_oauth, 0021_language-status, 0020_library_snapshots, 0019_sentences, 0018_syllables, 0017_library_registry, 0016_phonics_fingerprints, 0015_words_gloss_tags, 0014_schema_builder, 0013_session-profile, 0012_apps_schema_fetched_at; head is now 0011_apps"
    When I run "rollback" with the arguments "--to 0011_apps"
    Then the report should mention "nothing to roll back: head is already 0011_apps"
    When I run "migrate"
    Then every migration should be recorded once

  Scenario: A marked database is rolled back only when --deployment names it, even through a tunnel-shaped URL (spec 016)
    Given the database is migrated and seeded
    And the database is marked as the deployment "test"
    When I run "rollback" with the arguments "--to 0011_apps" through a tunnel-shaped URL to it
    Then it should fail with "confirm with --deployment test"
    When I run "status" with the arguments "" through a tunnel-shaped URL to it
    Then the report should mention "head: 0050_build-provenance"
    And the report should mention "deployment: test"
    When I run "rollback" with the arguments "--to 0011_apps --deployment test --allow-data-loss" through a tunnel-shaped URL to it
    Then the report should mention "head is now 0011_apps"

  Scenario Outline: The deployment confirmation on Postgres: another name, or a name for an unmarked database (spec 016 T011, US4.1, US4.3)
    Given the database is migrated and seeded
    And the database is marked as "<marker>"
    And I remember the contents of the database
    When I run "rollback" with the arguments "--to 0011_apps --deployment <given>" through a tunnel-shaped URL to it
    Then it should fail with exit code 5 and "<message>"
    And the database should hold exactly the remembered contents
    When I run "status" with the arguments "" through a tunnel-shaped URL to it
    Then the report should mention "head: 0050_build-provenance"

    Examples:
      | marker | given | message                                                          |
      | test   | prod  | --deployment prod does not match the database's marker "test"   |
      |        | test  | the database is not marked as a deployment                      |

  Scenario Outline: A usage error wins over a database nobody listens for: exit code 2, not 1 (spec 016 T020)
    When I run "<command>" with the arguments "<args>" where nothing listens
    Then it should fail with exit code <code> and "<message>"

    Examples:
      | command         | args                     | code | message                                                 |
      | rollback        | --steps two              | 2    | --steps takes a positive whole number                   |
      | rollback        |                          | 2    | give exactly one of --to and --steps                    |
      | rollback        | --to 0011_apps --steps 1 | 2    | give exactly one of --to and --steps                    |
      | drop-everything |                          | 2    | usage: db <migrate\|seed\|reset\|seed:ftm\|status\|rollback\|register-library\|backfill-packs\|copy-export\|copy-load\|copy-verify> |

  Scenario: The same rollback with valid flags fails because nothing listens: exit code 1 (spec 016 T020)
    When I run "rollback" with the arguments "--to 0011_apps" where nothing listens
    Then it should fail with exit code 1 and the hint "cannot reach Postgres at 127.0.0.1:1"


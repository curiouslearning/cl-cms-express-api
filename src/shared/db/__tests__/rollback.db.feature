Feature: Rolling migrations back on Postgres (spec 016)
  Each migration's down returns the schema to exactly what migrating to the previous migration produced, and a later
  migrate applies it again. A rollback is one transaction: refused before any change when a guarded table or column
  holds data, when an irreversible migration is in the way, or when the database has a migration this image does not
  know; undone completely when a statement fails. Each scenario uses its own empty database.

  Background:
    Given an empty local database

  Scenario: Every migration rolls back to the previous migration's schema, and applies again (up, down, up)
    When I walk the journal: migrate to each migration, roll it back one step, and migrate to it again
    Then every migration should have been walked
    And after each rollback the schema should equal the schema migrated to the previous migration
    And after each second migrate the schema should equal the schema after the first
    And after each step the tracking table should hold one row per migration up to it

  Scenario: Rolling back every migration empties the schema, and migrate rebuilds the same schema
    Given the database is migrated
    And I remember the schema
    When I roll back to "none"
    Then the public schema should hold nothing
    And the tracking table should hold 0 rows
    When I migrate
    Then the schema should equal the remembered schema
    And every migration should be recorded once

  Scenario: Rolling back to a tag, twice: the second run changes nothing
    Given the database is migrated
    When I roll back to "0011_apps"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link, 0031_user_ids, 0030_revision_rollback_of, 0029_pending_pack_deletions, 0028_library_file_sizes, 0027_revisions, 0026_requirements, 0025_language_app_overrides, 0024_engine_cacheable, 0023_content_item_pack_stats, 0022_mcp_oauth, 0021_language-status, 0020_library_snapshots, 0019_sentences, 0018_syllables, 0017_library_registry, 0016_phonics_fingerprints, 0015_words_gloss_tags, 0014_schema_builder, 0013_session-profile, 0012_apps_schema_fetched_at; head is now 0011_apps"
    And the status head should be "0011_apps"
    And I remember the schema
    When I roll back to "0011_apps"
    Then the report should be "nothing to roll back: head is already 0011_apps"
    And the schema should equal the remembered schema
    When I migrate
    Then the status head should be "0050_build-provenance"
    And every migration should be recorded once

  Scenario: Guarded objects that hold no data need no flag (a seeded database without its spec 017 rows, rolled back to 0011)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And the seeded schema versions and activations are removed
    When I roll back to "0011_apps"
    Then the status head should be "0011_apps"

  Scenario: A seeded database rolls back past 0014 only with data loss allowed (spec 017, research R15)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    When I roll back to "0013_session-profile"
    Then it should be refused with exit code 3 and "column apps.active_schema_id (0014_schema_builder)"
    And the refusal should mention "table app_schema_versions (0014_schema_builder)"
    And the refusal should mention "table app_schema_activations (0014_schema_builder)"
    And the refusal should mention "table app_content_versions (0014_schema_builder)"
    And the refusal should mention "column app_contents.synced_at (0014_schema_builder)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0013_session-profile" allowing data loss
    Then the report should mention "data was dropped from table library_assets (0017_library_registry), column apps.active_schema_id (0014_schema_builder)"
    And the status head should be "0013_session-profile"

  Scenario: An untouched 0021 rolls back without the flag (its guards name the defaults)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    When I roll back to "0020_library_snapshots"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link, 0031_user_ids, 0030_revision_rollback_of, 0029_pending_pack_deletions, 0028_library_file_sizes, 0027_revisions, 0026_requirements, 0025_language_app_overrides, 0024_engine_cacheable, 0023_content_item_pack_stats, 0022_mcp_oauth, 0021_language-status; head is now 0020_library_snapshots"
    And the status head should be "0020_library_snapshots"

  Scenario: Once Claude has registered, rolling 0022 back needs the flag (spec 025)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And an OAuth client "c-1" is registered
    When I roll back to "0021_language-status"
    Then it should be refused with exit code 3 and "table mcp_oauth_clients (0022_mcp_oauth)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0021_language-status" allowing data loss
    Then the report should mention "data was dropped from table mcp_oauth_clients (0022_mcp_oauth)"
    And the status head should be "0021_language-status"

  Scenario: Once an upload recorded its pack, rolling 0023 back needs the flag (spec 028)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And a content item records an extracted pack of 1200 bytes
    When I roll back to "0022_mcp_oauth"
    Then it should be refused with exit code 3 and "column content_items.pack_bytes (0023_content_item_pack_stats)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0022_mcp_oauth" allowing data loss
    Then the report should mention "data was dropped from column content_items.pack_bytes (0023_content_item_pack_stats)"
    And the status head should be "0022_mcp_oauth"

  Scenario: An untouched 0024 and 0025 roll back without the flag (spec 029: a default-aware guard, empty overrides)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    When I roll back to "0023_content_item_pack_stats"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link, 0031_user_ids, 0030_revision_rollback_of, 0029_pending_pack_deletions, 0028_library_file_sizes, 0027_revisions, 0026_requirements, 0025_language_app_overrides, 0024_engine_cacheable; head is now 0023_content_item_pack_stats"

  Scenario: An engine with caching turned off makes the rollback of 0024 need the flag (spec 029)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And the engine "ftm" is not cacheable
    When I roll back to "0023_content_item_pack_stats"
    Then it should be refused with exit code 3 and "column engines.cacheable (0024_engine_cacheable)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0023_content_item_pack_stats" allowing data loss
    Then the report should mention "data was dropped from column engines.cacheable (0024_engine_cacheable)"
    And the status head should be "0023_content_item_pack_stats"

  Scenario: An app linked to its engine makes the rollback of 0032 need the flag (spec 040, SC-004)
    Given the database is migrated and seeded
    And the token ends are removed
    When I roll back to "0031_user_ids"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link; head is now 0031_user_ids"
    When I migrate
    And the app "Feed The Monster" is linked to the engine "ftm"
    When I roll back to "0031_user_ids"
    Then it should be refused with exit code 3 and "column apps.engine_slug (0032_app_engine_link)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0031_user_ids" allowing data loss
    Then the report should mention "data was dropped from column apps.engine_slug (0032_app_engine_link)"
    And the status head should be "0031_user_ids"

  Scenario: A saved app override makes the rollback of 0025 need the flag (spec 029)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And an app override for "en" "ftm" is stored
    When I roll back to "0024_engine_cacheable"
    Then it should be refused with exit code 3 and "table language_app_overrides (0025_language_app_overrides)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0024_engine_cacheable" allowing data loss
    Then the report should mention "data was dropped from table language_app_overrides (0025_language_app_overrides)"
    And the status head should be "0024_engine_cacheable"

  Scenario: Once a game and a book have a requirements list, rolling 0026 back needs the flag (CLT-129)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And requirements lists are saved for the engine "crwp" and its book "my-family"
    When I roll back to "0025_language_app_overrides"
    Then it should be refused with exit code 3 and "table engine_requirement_versions (0026_requirements)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0025_language_app_overrides" allowing data loss
    Then the report should mention "data was dropped from table engine_requirement_versions (0026_requirements)"
    And the status head should be "0025_language_app_overrides"

  Scenario: Once a library file's size is kept, rolling 0028 back needs the flag (CLT-130)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And the image of the letter "a" in "en" is stored with 300 bytes
    When I roll back to "0027_revisions"
    Then it should be refused with exit code 3 and "column graphemes.image_bytes (0028_library_file_sizes)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0027_revisions" allowing data loss
    Then the report should mention "data was dropped from column graphemes.image_bytes (0028_library_file_sizes)"
    And the status head should be "0027_revisions"

  Scenario: A pending pack deletion makes the rollback of 0029 need the flag (CLT-213)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And a deletion of the pack version "v-gone" is pending
    When I roll back to "0028_library_file_sizes"
    Then it should be refused with exit code 3 and "table pending_pack_deletions (0029_pending_pack_deletions)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0028_library_file_sizes" allowing data loss
    Then the report should mention "data was dropped from table pending_pack_deletions (0029_pending_pack_deletions)"
    And the status head should be "0028_library_file_sizes"

  Scenario: A rollback revision makes the rollback of 0030 need the flag (CLT-220)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And revision 2 is stored as a rollback of revision 1
    When I roll back to "0029_pending_pack_deletions"
    Then it should be refused with exit code 3 and "column revisions.rollback_of (0030_revision_rollback_of)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0029_pending_pack_deletions" allowing data loss
    Then the report should mention "data was dropped from column revisions.rollback_of (0030_revision_rollback_of)"
    And the status head should be "0029_pending_pack_deletions"

  Scenario: Users make the rollback of 0031 need the flag: their ids would be lost (CLT-185)
    Given the database is migrated and seeded
    And the token ends are removed
    When I roll back to "0030_revision_rollback_of"
    Then it should be refused with exit code 3 and "column users.id (0031_user_ids)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0030_revision_rollback_of" allowing data loss
    Then the report should mention "data was dropped from column users.id (0031_user_ids)"
    And the status head should be "0030_revision_rollback_of"

  Scenario: Without users, 0031 rolls back without the flag (CLT-185)
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    When I roll back to "0030_revision_rollback_of"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link, 0031_user_ids; head is now 0030_revision_rollback_of"

  Scenario: UI text makes the rollback of 0033 need the flag (Git Issue #43)
    Given the database is migrated and seeded
    And the token ends are removed
    When I roll back to "0032_app_engine_link"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts; head is now 0032_app_engine_link"
    When I migrate
    And the UI text "common.cancel" "Cancel" is stored in "en"
    When I roll back to "0032_app_engine_link"
    Then it should be refused with exit code 3 and "table ui_texts (0033_ui_texts)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0032_app_engine_link" allowing data loss
    Then the report should mention "data was dropped from table ui_texts (0033_ui_texts)"
    And the status head should be "0032_app_engine_link"

  Scenario: A stored session or token end makes the rollback of 0034 need the flag (Git Issue #70)
    Given the database is migrated and seeded
    And a session with an end is stored
    When I roll back to "0033_ui_texts"
    Then it should be refused with exit code 3 and "column sessions.expires_at (0034_session-token-expiry), column mcp_tokens.expires_at (0034_session-token-expiry)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0033_ui_texts" allowing data loss
    Then the report should mention "data was dropped from column sessions.expires_at (0034_session-token-expiry), column mcp_tokens.expires_at (0034_session-token-expiry)"
    And the status head should be "0033_ui_texts"

  Scenario: Without stored ends, 0034 rolls back without the flag (Git Issue #70)
    Given the database is migrated and seeded
    And the token ends are removed
    When I roll back to "0033_ui_texts"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry; head is now 0033_ui_texts"

    Scenario: Rolling 0035 back needs no flag, even with draft languages; only the status default changes (Git Issue #73)
    Given the database is migrated and seeded
    And the language "es" has status "draft"
    When I roll back to "0034_session-token-expiry"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft; head is now 0034_session-token-expiry"
    And the default of the column "languages.status" should be "'active'::character varying"
    And the language "es" should still have status "draft"
    When I migrate
    Then the default of the column "languages.status" should be "'draft'::character varying"
    And the language "es" should still have status "draft"

  Scenario Outline: A language an editor changed makes the rollback of 0021 need the flag, naming the column
    Given the database is migrated and seeded
    And the token ends are removed
    And the users are removed
    And the language "es" has <column> "<value>"
    When I roll back to "0020_library_snapshots"
    Then it should be refused with exit code 3 and "column languages.<column> (0021_language-status)"
    And the refusal should mention "--allow-data-loss"
    And the status head should be "0050_build-provenance"
    When I roll back to "0020_library_snapshots" allowing data loss
    Then the report should mention "data was dropped from column languages.<column> (0021_language-status)"

    Examples:
      | column    | value   |
      | status    | retired |
      | script    | Arabic  |
      | direction | rtl     |

  Scenario: A guarded column holding data refuses the rollback, and nothing changes
    Given the database is migrated
    And a session with the name "Ada" is stored
    And I remember the schema
    When I roll back to "0012_apps_schema_fetched_at"
    Then it should be refused with exit code 3 and "column sessions.name (0013_session-profile)"
    And the refusal should mention "--allow-data-loss"
    And the schema should equal the remembered schema
    And the status head should be "0050_build-provenance"

  Scenario: The same rollback with data loss allowed runs and says what held data
    Given the database is migrated
    And a session with the name "Ada" is stored
    When I roll back to "0012_apps_schema_fetched_at" allowing data loss
    Then the report should mention "data was dropped from column sessions.name (0013_session-profile)"
    And the status head should be "0012_apps_schema_fetched_at"

  Scenario: A guarded table holding rows refuses the rollback, naming every such table
    Given the database is migrated and seeded
    When I roll back to "0010_phonics"
    Then it should be refused with exit code 3 and "table app_contents (0011_apps), table apps (0011_apps)"

  Scenario: A dry run reports the plan and changes nothing
    Given the database is migrated
    And I remember the schema
    When I roll back to "0011_apps" as a dry run
    Then the report should be "dry run: would roll back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link, 0031_user_ids, 0030_revision_rollback_of, 0029_pending_pack_deletions, 0028_library_file_sizes, 0027_revisions, 0026_requirements, 0025_language_app_overrides, 0024_engine_cacheable, 0023_content_item_pack_stats, 0022_mcp_oauth, 0021_language-status, 0020_library_snapshots, 0019_sentences, 0018_syllables, 0017_library_registry, 0016_phonics_fingerprints, 0015_words_gloss_tags, 0014_schema_builder, 0013_session-profile, 0012_apps_schema_fetched_at; head would be 0011_apps"
    And the schema should equal the remembered schema
    And the status head should be "0050_build-provenance"

  Scenario: An irreversible migration is never rolled back, and its manual steps are printed
    Given a migrations folder with an extra migration "0090_probe" whose down is irreversible
    And the database is migrated with that folder
    And I remember the schema
    When I roll back to "0050_build-provenance" with that folder
    Then it should be refused with exit code 4 and "0090_probe is irreversible (the up cannot be undone)"
    And the refusal should mention "by hand: 1. drop the probe table by hand; 2. delete its tracking row"
    And the refusal should be one line
    And its details should list "  1. drop the probe table by hand"
    And the schema should equal the remembered schema

  Scenario: A failing down statement undoes every step of the rollback
    Given a migrations folder with extra migrations "0090_probe" whose down fails and "0091_probe" whose down works
    And the database is migrated with that folder
    And I remember the schema
    When I roll back to "0050_build-provenance" with that folder
    Then it should be refused with exit code 1 and "rolling back 0090_probe failed, so nothing was changed"
    And the schema should equal the remembered schema
    And the tracking table should hold 53 rows

  Scenario: A database migrated by a newer image is refused, and its status head is unknown
    Given a migrations folder with an extra migration "0090_probe" whose down works
    And the database is migrated with that folder
    When I roll back to "0050_build-provenance"
    Then it should be refused with exit code 6 and "migrated by a newer image"
    And the status head should be "unknown"

  Scenario: The status of an empty and of a migrated database
    Then the status should be head "none", 0 applied of 51, pending "0000_engines … 0050_build-provenance"
    When I migrate
    Then the status should be head "0050_build-provenance", 51 applied of 51, pending ""

  Scenario: Two rollbacks at once: one rolls back, the other finds nothing to do
    Given the database is migrated
    When two rollbacks to "0011_apps" run at the same time
    Then one should report "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests, 0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, 0032_app_engine_link, 0031_user_ids, 0030_revision_rollback_of, 0029_pending_pack_deletions, 0028_library_file_sizes, 0027_revisions, 0026_requirements, 0025_language_app_overrides, 0024_engine_cacheable, 0023_content_item_pack_stats, 0022_mcp_oauth, 0021_language-status, 0020_library_snapshots, 0019_sentences, 0018_syllables, 0017_library_registry, 0016_phonics_fingerprints, 0015_words_gloss_tags, 0014_schema_builder, 0013_session-profile, 0012_apps_schema_fetched_at" and the other "nothing to roll back"
    And the status head should be "0011_apps"

  Scenario: A write in flight on a guarded table is waited for, then seen by the guard (spec 016 T008)
    Given the database is migrated
    And another session has stored, but not committed, a session with the name "Ada"
    When I start a rollback to "0012_apps_schema_fetched_at"
    And the rollback waits for the other session's lock
    And the other session commits
    Then the rollback should be refused with exit code 3 and "column sessions.name (0013_session-profile)"
    And the session "s1" should still be named "Ada"

  Scenario: 0045 rolls back without the flag while no recording exists; a version makes it need the flag (Git Issue #39)
    Given the database is migrated and seeded
    When I roll back to "0044_user-review-languages"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions; head is now 0044_user-review-languages"
    When recordings are stored the way the previous image stores them
    And I migrate
    And I roll back to "0044_user-review-languages"
    Then it should be refused with exit code 3 and "table library_audio_versions (0045_audio-versions)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0044_user-review-languages" allowing data loss
    Then the report should mention "data was dropped from table library_audio_versions (0045_audio-versions)"
    And the status head should be "0044_user-review-languages"

  Scenario: 0045 makes every recording already served version 1 and keeps what a grapheme's fingerprint is made of (Git Issue #39)
    Given the database is migrated and seeded
    When I roll back to "0044_user-review-languages"
    And recordings are stored the way the previous image stores them
    And I migrate
    Then the audio versions should be:
      | slot                | version | objectKey                 | fingerprint | bytes | uploadedBy                |
      | g9:audio:s9         | 1       | graphemes/g9/audio.mp3    | legacy      |       |                           |
      | n9:audio            | 1       | sentences/n9/audio.mp3    | fp-n9       | 9     |                           |
      | w9:audio            | 1       | words/w9/drafts/d9.mp3    | fp-w9       | 7     | ai@curiouslearning.org    |
      | y9:audio            | 1       | syllables/y9/audio.mp3    | legacy      |       |                           |
    And the sound "s9" should keep the fingerprint the code gave it before
    And the grapheme "g9"'s registered audio fingerprint should lead to the sound "s9"

  Scenario: Migrate waits for the migrations lock a rollback holds, then runs (spec 016 T009)
    Given another session holds the migrations lock
    When I start migrating
    And migrate waits for the migrations lock
    Then no table should exist yet
    When the other session releases the migrations lock
    And migrating finishes
    Then the status head should be "0050_build-provenance"

  Scenario: Two migrates at once run one after the other, without a nested transaction (spec 016 T016)
    When two migrates run at the same time
    Then both migrates should succeed
    And every migration should be recorded once
    And the status head should be "0050_build-provenance"
    And Postgres should not have warned about a transaction
    And the migrations lock should be free

  Scenario: A failing migration undoes every migration of its run and frees the lock (spec 016 T016)
    Given the database is migrated
    And I remember the schema
    And a migrations folder with an extra migration "0090_probe" that works and "0091_probe" whose up fails
    When I migrate with that folder
    Then migrating should have failed with "division by zero"
    And the schema should equal the remembered schema
    And the tracking table should hold 51 rows
    And the migrations lock should be free

  Scenario: Migrate over a single client connection, as the test:db global setup does (spec 016 T016)
    When I migrate over a single client connection
    Then the status head should be "0050_build-provenance"
    And the migrations lock should be free

  Scenario: A migrate that cannot get the migrations lock fails, migrates nothing and closes its connection (spec 016 T016)
    Given another session holds the migrations lock
    When I migrate with a lock timeout
    Then migrating should have failed with "lock timeout"
    And no table should exist yet
    And the migrate pool should hold no connection

  Scenario: A migration that cannot get a table lock in time gives up and changes nothing (Git Issue #200)
    Given a migrations folder whose second migration alters a table
    And only its first migration is applied
    And another session is reading that table
    When I migrate that folder with a lock timeout of 300 ms
    Then migrating should have failed with "gave up after 300 ms waiting for a database lock"
    And nothing of the second migration should be there
    And the migrate connection should have its own lock timeout again

  Scenario: A dry run that would destroy data is refused like the real run (spec 016 T011)
    Given the database is migrated
    And a session with the name "Ada" is stored
    When I roll back to "0012_apps_schema_fetched_at" as a dry run
    Then it should be refused with exit code 3 and "column sessions.name (0013_session-profile)"
    And the status head should be "0050_build-provenance"

  Scenario: A migration whose down file is missing at rollback time is refused (spec 016 T011)
    Given a migrations folder with an extra migration "0090_probe" whose down works
    And the down file of "0090_probe" is removed from that folder
    And the database is migrated with that folder
    And I remember the schema
    When I roll back to "0050_build-provenance" with that folder
    Then it should be refused with exit code 4 and "0090_probe has no down file (drizzle/down/0090_probe.sql)"
    And the schema should equal the remembered schema

  Scenario: A malformed down file at rollback time fails, and nothing changes (spec 016 T011)
    Given a migrations folder with an extra migration "0090_probe" whose down is "DROP TABLE \"probe_0015\";"
    And the database is migrated with that folder
    And I remember the schema
    When I roll back to "0050_build-provenance" with that folder
    Then it should be refused with exit code 1 and "drizzle/down/0090_probe.sql is malformed"
    And the refusal should mention "nothing was changed"
    And the schema should equal the remembered schema

  Scenario: A database without the drizzle schema has nothing applied: a tag is not applied (spec 016 T011)
    When I roll back to "0011_apps"
    Then it should be refused with exit code 2 and "--to 0011_apps is not applied (head is none)"

  Scenario: A database without the drizzle schema rolled back to none has nothing to do (spec 016 T011)
    When I roll back to "none"
    Then the report should be "nothing to roll back: head is already none"

  Scenario: An untouched 0036 rolls back without the flag; a manifest makes it need the flag (#121)
    Given the database is migrated and seeded
    When I roll back to "0035_language-status-draft"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps, 0036_game-manifests; head is now 0035_language-status-draft"
    When I migrate
    And a game manifest for "en" with one game is stored
    And I roll back to "0035_language-status-draft"
    Then it should be refused with exit code 3 and "table game_manifest_entries (0036_game-manifests)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0035_language-status-draft" allowing data loss
    Then the report should mention "data was dropped from table game_manifest_entries (0036_game-manifests), table game_manifests (0036_game-manifests)"
    And the status head should be "0035_language-status-draft"

  Scenario: An untouched 0037 rolls back without the flag; a recorded start-up step makes it need the flag (#121 T042)
    Given the database is migrated and seeded
    When I roll back to "0036_game-manifests"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log, 0037_game-manifest-steps; head is now 0036_game-manifests"
    When I migrate
    And the manifests' start-up step "121-refresh-untouched-language-manifests" is recorded
    And I roll back to "0036_game-manifests"
    Then it should be refused with exit code 3 and "table game_manifest_steps (0037_game-manifest-steps)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0036_game-manifests" allowing data loss
    Then the report should mention "data was dropped from table game_manifest_steps (0037_game-manifest-steps)"
    And the status head should be "0036_game-manifests"

  Scenario: An empty audit log rolls 0038 back without the flag; a stored entry makes it need the flag (Git Issue #63)
    Given the database is migrated and seeded
    When I roll back to "0037_game-manifest-steps"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state, 0038_audit-log; head is now 0037_game-manifest-steps"
    When I migrate
    And an audit entry is stored
    And I roll back to "0037_game-manifest-steps"
    Then it should be refused with exit code 3 and "table audit_entries (0038_audit-log)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0037_game-manifest-steps" allowing data loss
    Then the report should mention "data was dropped from table audit_entries (0042_audit-log-changes), table audit_entries (0038_audit-log)"
    And the status head should be "0037_game-manifest-steps"

  Scenario: An untouched 0039 rolls back without the flag; a manifest out of Production makes it need the flag (#122)
    Given the database is migrated and seeded
    And a game manifest for "en" with one game is stored
    When I roll back to "0038_audit-log"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals, 0039_game-manifest-state; head is now 0038_audit-log"
    When I migrate
    And the game manifest "m-1" is put in the state "qa"
    And I roll back to "0038_audit-log"
    Then it should be refused with exit code 3 and "column game_manifests.state (0039_game-manifest-state)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0038_audit-log" allowing data loss
    Then the report should mention "data was dropped from column game_manifests.state (0039_game-manifest-state)"
    And the status head should be "0038_audit-log"

  Scenario: An empty proposals table rolls 0040 back without the flag; a stored proposal makes it need the flag (Git Issue #119)
    Given the database is migrated and seeded
    When I roll back to "0039_game-manifest-state"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts, 0040_app-schema-proposals; head is now 0039_game-manifest-state"
    When I migrate
    And a schema proposal is stored
    And I roll back to "0039_game-manifest-state"
    Then it should be refused with exit code 3 and "table app_schema_proposals (0040_app-schema-proposals)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0039_game-manifest-state" allowing data loss
    Then the report should mention "data was dropped from table app_schema_proposals (0040_app-schema-proposals)"
    And the status head should be "0039_game-manifest-state"

  Scenario: 0041 rolls back without the flag while no draft was written; a draft makes it need the flag (Git Issue #120)
    Given the database is migrated and seeded
    When I roll back to "0040_app-schema-proposals"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes, 0041_content-drafts; head is now 0040_app-schema-proposals"
    When I migrate
    And a pending draft of the content "50000000-0000-4000-8000-000000000001" is stored
    And I roll back to "0040_app-schema-proposals"
    Then it should be refused with exit code 3 and "table app_content_drafts (0041_content-drafts)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0040_app-schema-proposals" allowing data loss
    Then the report should mention "data was dropped from table app_content_drafts (0041_content-drafts)"
    And the status head should be "0040_app-schema-proposals"

  Scenario: 0042 rolls back without the flag while the audit log is empty; a change entry makes it need the flag (Git Issue #118)
    Given the database is migrated and seeded
    When I roll back to "0041_content-drafts"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts, 0042_audit-log-changes; head is now 0041_content-drafts"
    When I migrate
    And a change entry is stored
    And I roll back to "0041_content-drafts"
    Then it should be refused with exit code 3 and "table audit_entries (0042_audit-log-changes)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0041_content-drafts" allowing data loss
    Then the report should mention "data was dropped from table audit_entries (0042_audit-log-changes)"
    And the status head should be "0041_content-drafts"

  Scenario: 0043 rolls back without the flag while no media draft was written; a draft makes it need the flag (Git Issue #83)
    Given the database is migrated and seeded
    When I roll back to "0042_audit-log-changes"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages, 0043_library-media-drafts; head is now 0042_audit-log-changes"
    When I migrate
    And a pending media draft of the grapheme "10000000-0000-4000-8000-000000000001" is stored
    And I roll back to "0042_audit-log-changes"
    Then it should be refused with exit code 3 and "table library_media_drafts (0043_library-media-drafts)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0042_audit-log-changes" allowing data loss
    Then the report should mention "data was dropped from table library_media_drafts (0043_library-media-drafts)"
    And the status head should be "0042_audit-log-changes"

  Scenario: 0044 rolls back without the flag while no reviewer is stored; one without languages makes it need the flag (Git Issue #61)
    Given the database is migrated and seeded
    When I roll back to "0043_library-media-drafts"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access, 0045_audio-versions, 0044_user-review-languages; head is now 0043_library-media-drafts"
    When I migrate
    And a reviewer who covers no language is stored
    And I roll back to "0043_library-media-drafts"
    Then it should be refused with exit code 3 and "column users.review_languages (0044_user-review-languages)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0043_library-media-drafts" allowing data loss
    Then the report should mention "data was dropped from column users.review_languages (0044_user-review-languages)"
    And the status head should be "0043_library-media-drafts"

  Scenario: 0046 rolls back without the flag while no change of access was recorded; one makes it need the flag (Git Issue #178)
    Given the database is migrated and seeded
    And a change entry is stored
    When I roll back to "0045_audio-versions"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews, 0046_audit-user-access; head is now 0045_audio-versions"
    When I migrate
    And a change of a person's access is stored
    And I roll back to "0045_audio-versions"
    Then it should be refused with exit code 3 and "column audit_entries.access (0046_audit-user-access)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0045_audio-versions" allowing data loss
    Then the report should mention "data was dropped from column audit_entries.access (0046_audit-user-access)"
    And the status head should be "0045_audio-versions"

  Scenario: 0047 rolls back without the flag while nothing is reviewed; a review makes it need the flag (Git Issue #40)
    Given the database is migrated and seeded
    When I roll back to "0046_audit-user-access"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups, 0047_asset-reviews; head is now 0046_audit-user-access"
    When I migrate
    And a review of the grapheme "10000000-0000-4000-8000-000000000001" is stored
    And I roll back to "0046_audit-user-access"
    Then it should be refused with exit code 3 and "table library_reviews (0047_asset-reviews)"
    And the status head should be "0050_build-provenance"
    When I roll back to "0046_audit-user-access" allowing data loss
    Then the report should mention "data was dropped from table library_reviews (0047_asset-reviews)"
    And the status head should be "0046_audit-user-access"

  Scenario: 0048 rolls back without the flag while no group exists; a group makes it need the flag (Git Issue #65)
    Given the database is migrated and seeded
    When I roll back to "0047_asset-reviews"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments, 0048_groups; head is now 0047_asset-reviews"
    When I migrate
    And the group "pilot-north" is stored with a manifest
    And I roll back to "0047_asset-reviews"
    Then it should be refused with exit code 3 and "table groups (0048_groups)"
    When I roll back to "0047_asset-reviews" allowing data loss
    Then the report should mention "table groups (0048_groups)"
    And the status head should be "0047_asset-reviews"

  Scenario: 0049 rolls back without the flag while nothing is assigned; a review assignment makes it need the flag (Git Issue #62)
    Given the database is migrated and seeded
    When I roll back to "0048_groups"
    Then the report should be "rolled back 0050_build-provenance, 0049_review-assignments; head is now 0048_groups"
    When I migrate
    And a review assignment in "sw" with one check is stored
    And I roll back to "0048_groups"
    Then it should be refused with exit code 3 and "table review_assignments (0049_review-assignments)"
    When I roll back to "0048_groups" allowing data loss
    Then the report should mention "table review_assignments (0049_review-assignments)"
    And the status head should be "0048_groups"

  Scenario: 0050 rolls back without the flag while no upload or Publish recorded where it came from; one makes it need the flag (Git Issue #58)
    Given the database is migrated and seeded
    When I roll back to "0049_review-assignments"
    Then the report should be "rolled back 0050_build-provenance; head is now 0049_review-assignments"
    When I migrate
    And a Publish with its provenance and an upload with its checksum and role are stored
    And I roll back to "0049_review-assignments"
    Then it should be refused with exit code 3 and "column revisions.provenance (0050_build-provenance)"
    And it should be refused with exit code 3 and "column content_items.sha256 (0050_build-provenance)"
    When I roll back to "0049_review-assignments" allowing data loss
    Then the report should mention "column content_items.uploaded_role (0050_build-provenance)"
    And the status head should be "0049_review-assignments"

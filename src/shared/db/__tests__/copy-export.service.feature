Feature: Export an environment's content into a bundle (spec 084 Story 1, Git Issue #84)

  Background:
    Given a source environment with languages "en", "fr" and "qa"

  Scenario: The export writes every moved table, the files they point to, and checksums that match
    When I export the source
    Then the export should succeed
    And the bundle should hold a table file for every moved table
    And every table's row count in the manifest should match the source
    And the bundle should hold the uploads files "graphemes/g-fr/image.png, graphemes/g-fr/sounds/s-fr/audio.mp3, words/w-fr/audio.mp3, zips/ftm-lang-fr-v1-bbbbbbbb.zip, icons/ftm___fr-v1-bbbbbbbb.png"
    And the bundle should hold the content files "static/packs/c-engine/manifest.json, static/packs/c-fr/files/a.png, static/icons/c-fr.png"
    And the bundle should not hold the content file "static/v2/index.json"
    And the bundle should not hold the uploads file "health/probe"
    And the bundle should pass its checks
    And the manifest should record the source deployment "test" at head "0033_ui_texts"
    And the manifest should record the source API base "https://test.example.org"
    And the source should be unchanged

  Scenario: The export names the source's stores in its report and its bundle (Git Issue #105, finding (b))
    When I export the source
    Then the export should succeed
    And the export report should say "uploads store: gcs bucket cms-test-files"
    And the export report should say "content store: gcs bucket cms-test-content"
    And the manifest should record the source stores

  Scenario: A resolved URL that does not start with the source's API base stops the export (Git Issue #105, finding (a))
    When I export the source with the API base "https://other.example.org"
    Then the export should fail with exit code 1 naming "acv-fr /word/audioUrl: https://test.example.org/api/words/w-fr/audio"
    And the output folder should hold no manifest

  Scenario: Resolved URLs need a known source API base (Git Issue #105, finding (a))
    When I export the source without an API base
    Then the export should fail with exit code 2 naming "--api-base"
    And the output folder should not exist

  Scenario: Every table is read in one snapshot (Git Issue #105, finding (g))
    When I export the source
    Then the export should succeed
    And every moved table should have been read once, all in one snapshot

  Scenario: What stays on test is not in the bundle
    When I export the source
    Then the bundle should hold no table "users, sessions, mcp_tokens, revisions"

  Scenario: The requirement lists and their activations are in the bundle (Git Issue #105, finding (c))
    When I export the source excluding "qa"
    Then the export should succeed
    And the bundle's "engine_requirement_versions" table should hold 1 row
    And the bundle's "requirement_activations" table should hold 1 row

  Scenario: An excluded language leaves with every row and file that belongs to it
    When I export the source excluding "qa"
    Then the export should succeed
    And no row in the bundle should belong to the language "qa"
    And the bundle's "grapheme_sounds" table should hold 1 row
    And the bundle's "app_content_versions" table should hold 1 row
    And the bundle should not hold the uploads file "graphemes/g-qa/sounds/s-qa/audio.mp3"
    And the bundle should not hold the uploads file "zips/ftm-lang-qa-v1-cccccccc.zip"
    And the manifest should name the excluded languages "qa"

  Scenario: Recordings of a language that no longer exists stay behind and are reported (Git Issue #39)
    Given the source also keeps the recordings of a deleted language "zz"
    When I export the source
    Then the export should succeed
    And the bundle's "library_audio_versions" table should hold 1 row
    And the bundle's "library_grapheme_audio" table should hold 0 rows
    And the bundle should not hold the uploads file "words/w-zz/audio/one.mp3"
    And the export report should say "skipped: library_audio_versions: 2 row(s) of the language zz, which no longer exists"
    And the export report should say "skipped: library_grapheme_audio: 1 row(s) of the language zz, which no longer exists"

  Scenario: An excluded language that does not exist is refused
    When I export the source excluding "xx"
    Then the export should fail with exit code 2 naming "xx"
    And the output folder should not exist

  Scenario: A missing file stops the export and no manifest is written
    Given the source uploads store has lost "words/w-fr/audio.mp3"
    When I export the source
    Then the export should fail with exit code 1 naming "words/w-fr/audio.mp3"
    And the output folder should hold no manifest

  Scenario: A pack the rows call extracted but whose manifest is gone is a missing file
    Given the source content store has lost "static/packs/c-fr/manifest.json"
    When I export the source
    Then the export should fail with exit code 1 naming "static/packs/c-fr/manifest.json"

  Scenario: With --allow-missing the bundle lists the missing file
    Given the source uploads store has lost "words/w-fr/audio.mp3"
    When I export the source allowing missing files
    Then the export should succeed
    And the manifest should list the missing uploads file "words/w-fr/audio.mp3" of table "words"
    And the bundle should pass its checks

  Scenario: A missing file of an earlier recording is a warning; of the one the word serves, a refusal (Git Issue #39)
    Given the source keeps an earlier recording of "w-fr" whose file "words/w-fr/audio/earlier.mp3" is gone
    When I export the source
    Then the export should succeed
    And the manifest should list the missing uploads file "words/w-fr/audio/earlier.mp3" of table "library_audio_versions"
    And the export report should say "warning: earlier recording missing: uploads words/w-fr/audio/earlier.mp3"
    And the export report should end with ", 1 earlier recording(s) missing, 0 missing, 1 typed link warning(s)"

  Scenario: A missing file that a word serves is refused under the word's table, though a version names it too (Git Issue #39)
    Given the source keeps an earlier recording of "w-fr" whose file "words/w-fr/audio/earlier.mp3" is gone
    And the source uploads store has lost "words/w-fr/audio.mp3"
    When I export the source
    Then the export should fail with exit code 1 naming "missing: uploads words/w-fr/audio.mp3 (words)"
    And the output folder should hold no manifest

  Scenario: An output folder that is not empty is refused
    Given the output folder already holds a file
    When I export the source
    Then the export should fail with exit code 2 naming "not empty"

  Scenario: An empty source exports an empty bundle
    Given an empty source environment
    When I export the source
    Then the export should succeed
    And every table's row count in the manifest should be 0
    And the bundle should pass its checks

  Scenario: An older version without reference rows is checked too (Git Issue #105, review of #106)
    Given the source also holds an older version of "ac-fr" resolved with the API base "https://old.example.org"
    When I export the source
    Then the export should fail with exit code 1 naming "acv-fr-0 /word/audioUrl: https://old.example.org/api/words/w-fr/audio"
    And the output folder should hold no manifest

  Scenario: A base that is only the start of the one the documents were resolved with is refused (Git Issue #105, review of #106)
    Given the source also holds an older version of "ac-fr" resolved with the API base "https://test.example.org/cms"
    When I export the source
    Then the export should fail with exit code 1 naming "acv-fr-0 /word/audioUrl: https://test.example.org/cms/api/words/w-fr/audio"

  Scenario: An authored URL outside any reference is neither checked nor recorded (Git Issue #105, review of #106)
    Given the source also holds an older version of "ac-fr" resolved with the API base "https://test.example.org"
    When I export the source
    Then the export should succeed
    And the export report should say "api base: https://test.example.org (2 resolved URL(s))"

  Scenario: The export warns about typed links under the source's API base (Git Issue #105, review nits)
    When I export the source
    Then the export should succeed
    And the export report should say "warning: typed link under the source's API base, copied unchanged: acv-fr /linkUrl: https://test.example.org/keep"
    And the export report should end with "export: "

  Scenario: A typed link under another host, or in a language left out, is not warned about (Git Issue #105, review nits)
    Given the source's version "acv-fr" also holds the typed link "https://test.example.org.evil/x" at "otherUrl"
    And the source's version "acv-qa" also holds the typed link "https://test.example.org/qa" at "linkUrl"
    When I export the source excluding "qa"
    Then the export should succeed
    And the export report should warn about exactly "acv-fr /linkUrl: https://test.example.org/keep"

  Scenario: The export's last line counts the typed link warnings (Git Issue #105, review of #108)
    When I export the source
    Then the export should succeed
    And the export report should end with ", 0 missing, 1 typed link warning(s)"

  Scenario: A typed link with its host in capitals is warned about (Git Issue #105, review of #108)
    Given the source's version "acv-fr" also holds the typed link "https://TEST.example.org:443/caps" at "capsUrl"
    When I export the source
    Then the export should succeed
    And the export report should say "warning: typed link under the source's API base, copied unchanged: acv-fr /capsUrl: https://TEST.example.org:443/caps"
    And the export report should end with ", 0 missing, 2 typed link warning(s)"

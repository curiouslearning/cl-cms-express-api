Feature: The parent app contract's sample files are what the CMS publishes (issue #87, FR-003 to FR-006)
  The samples in docs/game-developer-spec/parent-app-samples/ sit at their bucket paths. Each run rebuilds them from
  the repository's fixtures through the real pipeline: the pack backfill (spec 034, which extracts each fixture ZIP
  with spec 028's code) and a Publish through the API, then compares. A sample that drifts from the CMS's output fails
  here, naming the file. Pack ids are the fixture items of "crwp:the-cat::en": engine 07, core 08, lang 09
  (c0000000-0000-4000-8000-0000000000NN). To rewrite the samples after an intended change, run
  UPDATE_PARENT_APP_SAMPLES=1 npx jest developer-spec.samples (it rewrites them, then fails on purpose; it is refused
  when CI is set), review the diff, and run again without the variable.

  Background:
    Given the fixtures are published through the pack backfill and the publish API

  Scenario Outline: Each committed sample equals the file the CMS writes
    Then the sample "<path>" should equal the content store's file

    Examples:
      | path                                                                                  |
      | static/v2/index.json                                                                  |
      | static/v2/languages/en.json                                                           |
      | static/packs/c0000000-0000-4000-8000-000000000007/manifest.json                       |
      | static/packs/c0000000-0000-4000-8000-000000000008/manifest.json                       |
      | static/packs/c0000000-0000-4000-8000-000000000009/manifest.json                       |
      | static/packs/c0000000-0000-4000-8000-000000000008/files/content/the-cat/book.json     |

  Scenario: The committed samples are exactly the set above
    Then the samples folder should hold exactly the 6 files above

  Scenario: The samples pass the v2 format check
    Then the sample "static/v2/index.json" should pass the v2 "index" check
    And the sample "static/v2/languages/en.json" should pass the v2 "languageFile" check
    And the sample "static/packs/c0000000-0000-4000-8000-000000000007/manifest.json" should pass the v2 "packManifest" check
    And the sample "static/packs/c0000000-0000-4000-8000-000000000008/manifest.json" should pass the v2 "packManifest" check
    And the sample "static/packs/c0000000-0000-4000-8000-000000000009/manifest.json" should pass the v2 "packManifest" check

  Scenario: A downloaded pack file can be verified with its manifest entry
    Then the sample pack file "content/the-cat/book.json" of pack "c0000000-0000-4000-8000-000000000008" should have the size, MD5 and SHA-256 of its manifest entry

  Scenario: Each pack in the language file is the pack its manifest describes
    Then each pack of the app "crwp:the-cat::en" in the sample language file should have the id and size of its sample manifest's itemId and totalBytes

  Scenario: A sample that differs is reported by its path
    When the sample "static/v2/index.json" is compared with its "revision" changed to 99
    Then the comparison should fail naming "static/v2/index.json"

  Scenario: Each sample shown on the contract page equals its committed file (FR-005)
    Then each "<!-- sample: <path> -->" block of "docs/game-developer-spec/parent-app-contract.md" should equal the committed sample at that path
    And the page should show the samples "static/v2/index.json, static/v2/languages/en.json, static/packs/c0000000-0000-4000-8000-000000000008/manifest.json"

  Scenario: The checksum sample on the contract page is the sample file's exact bytes and hashes (Git Issue #87 review)
    Then the "<!-- bytes: <path> -->" block of "docs/game-developer-spec/parent-app-contract.md" for "static/packs/c0000000-0000-4000-8000-000000000008/files/content/the-cat/book.json" should be its exact bytes
    And the page "docs/game-developer-spec/parent-app-contract.md" should state the size, MD5 and SHA-256 of "static/packs/c0000000-0000-4000-8000-000000000008/files/content/the-cat/book.json"

  Scenario: An update run cannot pass as a check
    Then an update run should be refused when "CI" is set
    And an update run should end with a failure asking for a run without the variable

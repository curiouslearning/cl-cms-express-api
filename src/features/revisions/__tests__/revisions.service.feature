Feature: Publishing the v2 files (spec 032, CLT-209)
  The service takes the publish slot, generates the files from the CMS data, checks every referenced pack and icon,
  writes the language files and then index.json, asks the CDN to clear them and records the revision. The clock reads
  2026-11-20 09:30 UTC; the content bucket holds every referenced file unless a scenario says otherwise.

  Scenario: The first publish is revision 1 (AC13 first publish)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 1 "published" with 1 language and 1 app
    And the bucket file "static/v2/languages/es.json" should have revision 1
    And the bucket file "static/v2/index.json" should have revision 1
    And the bucket index should list "es" and be published at the start time
    And the snapshot should have been loaded for revision 1 at the start time

  Scenario: The next publish counts failed revisions too (AC2, AC13 normal publish)
    Given revisions exist:
      | number | state     |
      | 1      | published |
      | 2      | failed    |
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 3 "published" with 1 language and 1 app
    And the bucket file "static/v2/languages/es.json" should have revision 3
    And the bucket file "static/v2/index.json" should have revision 3

  Scenario: Language files are written first, index.json last, as JSON with a short public cache (AC4)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps                |
      | es   | active | ftm                 |
      | en   | active | ftm, crwp:my-family |
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 1 "published" with 2 languages and 3 apps
    And the content bucket should have been written in order:
      | path                        |
      | static/v2/languages/en.json |
      | static/v2/languages/es.json |
      | static/v2/index.json        |
    And every write should be JSON with a 60-second public cache

  Scenario: A language that is no longer published leaves the index; its old file stays (AC5)
    Given no revision exists
    And the content bucket already holds "static/v2/languages/fr.json" as {"old":true}
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
      | fr   | draft  | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the bucket index should list "es" and be published at the start time
    And the bucket file "static/v2/languages/fr.json" should still be {"old":true}
    And the content bucket should have been written in order:
      | path                        |
      | static/v2/languages/es.json |
      | static/v2/index.json        |

  Scenario: The CDN is asked once, after the writes, to clear what was written (AC7)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the purger should have been asked once to clear:
      | path                        |
      | static/v2/index.json        |
      | static/v2/languages/en.json |
      | static/v2/languages/es.json |

  Scenario: A failing purger leaves the revision published, with a warning (AC7, AC13 purger failure)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the CDN purger fails with "boom"
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 1 "published" with 1 language and 1 app
    And the answer and revision 1 should carry the warning "The CDN cache could not be cleared: boom"
    And revision 1 should be "published"

  Scenario: The revision records what was published (AC8)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then revision 1 should be "published"
    And revision 1 should hold the written files as their JSON, by "memory", with no warnings and no error
    And revision 1 should hold the files "static/v2/languages/en.json, static/v2/languages/es.json, static/v2/index.json" with 2 languages and 2 apps

  Scenario: Nothing published and nothing running (AC11)
    Given no revision exists
    Then the status should be:
      """
      { "live": null, "running": null }
      """

  Scenario: The live revision is the newest published one; a recent running publish is reported (AC11, Q-c)
    Given revisions exist:
      | number | state     | startedAt |
      | 1      | published | 09:00     |
      | 2      | failed    | 09:10     |
    And a publish by "admin@curiouslearning.org" has been running since 09:25
    Then the status should be:
      """
      {
        "live": { "number": 1, "state": "published", "startedBy": "editor@curiouslearning.org",
                  "startedAt": "2026-11-20T09:00:00.000Z", "finishedAt": "2026-11-20T09:00:00.000Z",
                  "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [] },
        "running": { "number": 3, "startedBy": "admin@curiouslearning.org", "startedAt": "2026-11-20T09:25:00.000Z",
                     "releasesAt": "2026-11-20T09:35:00.000Z" }
      }
      """

  Scenario: A running publish older than 10 minutes is not reported as running (Q-c)
    Given no revision exists
    And a publish by "admin@curiouslearning.org" has been running since 09:15
    Then the status should be:
      """
      { "live": null, "running": null }
      """

  Scenario: A running publish blocks a new one (AC9, AC13 concurrent publish)
    Given no revision exists
    And a publish by "admin@curiouslearning.org" has been running since 09:25
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 409 "PUBLISH_RUNNING"
    And the error message should be "A publish started by admin@curiouslearning.org at 2026-11-20T09:25:00.000Z is still running; try again after 2026-11-20T09:35:00.000Z."
    And the error details should be:
      """
      { "number": 1, "startedBy": "admin@curiouslearning.org", "startedAt": "2026-11-20T09:25:00.000Z",
        "releasesAt": "2026-11-20T09:35:00.000Z" }
      """
    And there should be no revision 2
    And nothing should have been written

  Scenario: A running publish older than 10 minutes is failed and does not block (AC9)
    Given no revision exists
    And a publish by "admin@curiouslearning.org" has been running since 09:15
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 2 "published" with 1 language and 1 app
    And revision 1 should be "failed"
    And revision 1 should have the error "PUBLISH_TIMED_OUT"

  Scenario Outline: Nothing to publish is refused and recorded (AC10, AC13 nothing to publish)
    Given no revision exists
    And the CMS has the languages:
      | code | status   | apps   |
      | es   | <status> | <apps> |
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 422 "NOTHING_TO_PUBLISH"
    And the error message should be "Nothing to publish: make at least one language Active and give it an app whose packs are ready."
    And the error details should be:
      """
      { "revision": 1 }
      """
    And nothing should have been written
    And the purger should not have been asked
    And revision 1 should be "failed"
    And revision 1 should have recorded the same error details
    And revision 1 should hold the files "static/v2/index.json" with 0 languages and 0 apps

    Examples:
      | status | apps |
      | draft  | ftm  |
      | active |      |

  Scenario: An invalid language file is refused, naming the file, field and language
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | title |
      | es   | active | ftm  |       |
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 422 "V2_INVALID_FILE"
    And the error details should match the file "static/v2/languages/es.json", the field "/apps/0/title" and the language "es"
    And nothing should have been written
    And revision 1 should be "failed"
    And revision 1 should hold no files

  Scenario: An invalid index is refused, naming the field without a language
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | nativeName |
      | es   | active | ftm  | (empty)    |
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 422 "V2_INVALID_FILE"
    And the error details should match the file "static/v2/index.json", the field "/languages/0/nativeName" and no language
    And nothing should have been written
    And revision 1 should be "failed"

  Scenario: A missing pack manifest is refused before anything is written (AC3, AC13 missing pack)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the content bucket lacks "static/packs/lang-ftm-es/manifest.json"
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 422 "MISSING_FILES"
    And the error message should be "1 file(s) the published apps need are missing from the content bucket. Re-upload the pack in the Library."
    And the error details should be:
      """
      { "revision": 1, "missing": [
        { "path": "static/packs/lang-ftm-es/manifest.json", "kind": "lang-pack", "langCode": "es", "appId": "ftm::es",
          "engine": "ftm", "packId": "lang-ftm-es" } ] }
      """
    And nothing should have been written
    And revision 1 should be "failed"
    And revision 1 should have recorded the same error details
    And revision 1 should hold the files "static/v2/languages/es.json, static/v2/index.json" with 1 language and 1 app

  Scenario: Every missing file is listed, once per app, sorted; each path is checked once (AC3)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps                |
      | es   | active | ftm                 |
      | en   | active | ftm, crwp:my-family |
    And the content bucket lacks "static/packs/engine-ftm/manifest.json"
    And the content bucket lacks "static/packs/core-crwp-my-family/manifest.json"
    And the content bucket lacks "static/icons/lang-ftm-es.png"
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 422 "MISSING_FILES"
    And the error details should be:
      """
      { "revision": 1, "missing": [
        { "path": "static/packs/core-crwp-my-family/manifest.json", "kind": "core-pack", "langCode": "en",
          "appId": "crwp:my-family::en", "engine": "crwp", "packId": "core-crwp-my-family" },
        { "path": "static/packs/engine-ftm/manifest.json", "kind": "engine-pack", "langCode": "en", "appId": "ftm::en",
          "engine": "ftm", "packId": "engine-ftm" },
        { "path": "static/icons/lang-ftm-es.png", "kind": "icon", "langCode": "es", "appId": "ftm::es", "engine": "ftm",
          "packId": "lang-ftm-es" },
        { "path": "static/packs/engine-ftm/manifest.json", "kind": "engine-pack", "langCode": "es", "appId": "ftm::es",
          "engine": "ftm", "packId": "engine-ftm" } ] }
      """
    And each referenced path should have been checked once
    And nothing should have been written

  Scenario: An unreachable bucket during the existence check is a 503 and nothing is written
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the content bucket cannot be reached for the existence check
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "STORAGE_UNAVAILABLE"
    And the error details should be:
      """
      { "revision": 1 }
      """
    And nothing should have been written
    And revision 1 should be "failed"

  Scenario: An unexpected error fails the revision and is passed on unchanged
    Given no revision exists
    And the snapshot loader fails with "database is down"
    When "editor@curiouslearning.org" publishes
    Then the publish should fail with the unexpected error "database is down"
    And revision 1 should be "failed"
    And revision 1 should have the error "INTERNAL_ERROR"

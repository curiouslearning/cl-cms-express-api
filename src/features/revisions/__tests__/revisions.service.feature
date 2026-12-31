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
    And the answer and revision 1 should carry the warning "The CDN cache could not be cleared. Apps may see the previous files until the cached copies expire."
    And the logger should have one warning for revision 1 with the error "boom"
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
                  "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [], "rollbackOf": null },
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
    And the logger should have one warning with the key "static/packs/engine-ftm/manifest.json" and the error "storage unavailable"
    And revision 1 should have recorded the answered details and the cause "storage unavailable"

  Scenario: An unexpected error fails the revision and is passed on unchanged
    Given no revision exists
    And the snapshot loader fails with "database is down"
    When "editor@curiouslearning.org" publishes
    Then the publish should fail with the unexpected error "database is down"
    And revision 1 should be "failed"
    And revision 1 should have the error "INTERNAL_ERROR"
    And the one audit entry should be a "publish" that failed with "INTERNAL_ERROR", without "database is down"

  Scenario: A write that fails part-way leaves index.json old and tells the editor what is live (AC6, AC13 partial write failure)
    Given revisions exist:
      | number | state     |
      | 1      | published |
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
      | es   | active | ftm  |
    And the content bucket fails its 2nd write
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_WRITE_FAILED"
    And the error message should be "Publish stopped part-way: 1 language(s) were already updated for app users. Publish again to finish."
    And the error details should be:
      """
      { "revision": 2, "failedPath": "static/v2/languages/es.json", "written": ["static/v2/languages/en.json"],
        "liveChanged": true }
      """
    And the content bucket should have been written in order:
      | path                        |
      | static/v2/languages/en.json |
    And revision 2 should be "failed"
    And the logger should have one warning with the key "static/v2/languages/es.json" and the error "storage unavailable"
    And revision 2 should have recorded the answered details and the cause "storage unavailable"
    And the purger should not have been asked
    And the status should be:
      """
      { "live": { "number": 1, "state": "published", "startedBy": "editor@curiouslearning.org",
                  "startedAt": "2026-11-20T09:00:00.000Z", "finishedAt": "2026-11-20T09:00:00.000Z",
                  "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [], "rollbackOf": null },
        "running": null }
      """

  Scenario: A first write that fails changes nothing live
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the content bucket fails its 1st write
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_WRITE_FAILED"
    And the error message should be "Publish failed before anything was written. Publish again."
    And the error details should be:
      """
      { "revision": 1, "failedPath": "static/v2/languages/es.json", "written": [], "liveChanged": false }
      """

  Scenario: A publish taken over before its first write writes nothing (FR-017)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the publish is taken over before the first write
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 409 "PUBLISH_TAKEN_OVER"
    And the error message should be "This publish took longer than 10 minutes and another one took over; nothing was written."
    And the error details should be:
      """
      { "revision": 1, "written": [], "indexWritten": false }
      """
    And nothing should have been written
    And revision 1 should be "running"

  Scenario: A publish taken over after its language files does not write index.json (FR-017)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the publish is taken over before index.json
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 409 "PUBLISH_TAKEN_OVER"
    And the error message should mention "1 language file(s) were already written and are live"
    And the error details should be:
      """
      { "revision": 1, "written": ["static/v2/languages/es.json"], "indexWritten": false }
      """
    And the content bucket should have been written in order:
      | path                        |
      | static/v2/languages/es.json |

  Scenario: A publish taken over after index.json was written says so (FR-017)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the publish is taken over after index.json is written
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 409 "PUBLISH_TAKEN_OVER"
    And the error details should be:
      """
      { "revision": 1, "written": ["static/v2/languages/es.json"], "indexWritten": true }
      """
    And the error message should mention "index.json and 1 language file(s) are live"

  Scenario: A publish during shutdown writes nothing and is recorded as interrupted (FR-017)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the server is shutting down
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_INTERRUPTED"
    And the error message should be "The server is restarting. Publish again in a minute."
    And nothing should have been written
    And revision 1 should be "failed"
    And revision 1 should have the error "PUBLISH_INTERRUPTED"

  Scenario: A written publish whose revision cannot be recorded says its files are live, and is recorded as failed (Git Issue #71)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And recording the outcome fails with a database error
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_NOT_RECORDED"
    And the error message should be "The files were published, but the revision could not be recorded. Publish again to record it."
    And the error details should be:
      """
      { "revision": 1, "written": ["static/v2/languages/es.json"], "indexWritten": true, "liveChanged": true }
      """
    And the logger should have 1 error line naming revision 1
    And revision 1 should be "failed"
    And revision 1 should have recorded the same error details
    And revision 1 should hold the files "static/v2/languages/es.json, static/v2/index.json" with 1 language and 1 app
    And the one audit entry should be a "publish" that failed with "PUBLISH_NOT_RECORDED"
    When "editor@curiouslearning.org" publishes again, the database working again
    Then the publish should answer revision 2 "published" with 1 language and 1 app

  Scenario: When the failed record cannot be written either, the answer is the same and the revision stays running (Git Issue #71)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And recording the outcome fails with a database error
    And recording a failure fails with a database error too
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_NOT_RECORDED"
    And the logger should have 2 error lines naming revision 1
    And revision 1 should be "running"

  Scenario: A record that went through despite its error answers the published revision (Git Issue #71)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And recording the outcome fails with a database error after the record was written
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 1 "published" with 1 language and 1 app
    And revision 1 should be "published"
    And the one audit entry should be a "publish" that succeeded with revision 1

  Scenario: A revision taken over while its record failed answers that it was taken over after its files (Git Issue #71)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And recording the outcome fails with a database error after another publish took the revision over
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 409 "PUBLISH_TAKEN_OVER"
    And the error details should be:
      """
      { "revision": 1, "written": ["static/v2/languages/es.json"], "indexWritten": true }
      """
    And revision 1 should have the error "PUBLISH_TIMED_OUT"
    And the one audit entry should be a "publish" that failed with "PUBLISH_TAKEN_OVER"

  Scenario: A shutdown seen before index.json stops there and says what is live (FR-017)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the server starts shutting down once the language files are written
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_INTERRUPTED"
    And the error details should be:
      """
      { "revision": 1, "written": ["static/v2/languages/es.json"], "liveChanged": true }
      """
    And the content bucket should have been written in order:
      | path                        |
      | static/v2/languages/es.json |
    And revision 1 should have the error "PUBLISH_INTERRUPTED"

  # Preview (spec 036, CLT-220): the cases the API scenarios can't reach easily.

  Scenario: A language no longer in the CMS is dropped as deleted, a draft one as not active (spec 036 I6)
    Given no revision exists
    And revision 1 published the languages "de, en, es"
    And the CMS has the languages:
      | code | status | apps |
      | en   | draft  | ftm  |
      | es   | active | ftm  |
    When the preview is asked for
    Then the preview should match:
      """
      { "comparedTo": { "number": 1, "rollbackOf": null }, "anythingToPublish": true,
        "summary": { "languageCount": 1, "appCount": 1 },
        "changes": [{ "langCode": "de", "change": "dropped", "reason": "deleted" },
                    { "langCode": "en", "change": "dropped", "reason": "not-active" }] }
      """

  Scenario: A preview of data the generator refuses names no revision and records none (spec 036 edge case)
    Given no revision exists
    And revision 1 published the languages "es"
    And the CMS has the languages:
      | code | status | apps | nativeName |
      | es   | active | ftm  | (empty)    |
    When the preview is asked for
    Then the preview should be refused with 422 "V2_INVALID_FILE", naming no revision and recording none

  # Rollback (spec 036, CLT-220): the warnings and the exact files written.

  Scenario: A rollback warns for each restored language that is not active now, and writes the stored files restamped (spec 036 AC10, I3, I10)
    Given no revision exists
    And revision 1 published the languages "de, en, es"
    And revision 2 published the languages "es"
    And the CMS has the languages:
      | code | status | apps |
      | en   | draft  | ftm  |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" rolls back to revision 1
    Then the rollback should answer revision 3, a rollback of 1, with the warnings:
      | langCode | message                                                                                 |
      | de       | The language "de" is no longer in the CMS, but the rollback put it back for app users. |
      | en       | The language "en" is draft in the CMS, but the rollback put it back for app users.     |
    And the bucket file "static/v2/languages/de.json" should be revision 1's stored file with revision 3
    And the bucket file "static/v2/languages/en.json" should be revision 1's stored file with revision 3
    And the bucket file "static/v2/languages/es.json" should be revision 1's stored file with revision 3
    And the bucket file "static/v2/index.json" should be revision 1's stored file with revision 3

  Scenario: A rollback to a revision that did not publish is refused and logged as failed (Git Issue #63)
    Given revisions exist:
      | number | state     |
      | 1      | published |
      | 2      | failed    |
    When "editor@curiouslearning.org" rolls back to revision 2
    Then the publish should be refused with 409 "ROLLBACK_TARGET_NOT_PUBLISHED"
    And the one audit entry should be a "rollback" that failed with "ROLLBACK_TARGET_NOT_PUBLISHED"

  Scenario: A rollback whose revision cannot be recorded says to roll back to that revision again, not to publish (Git Issue #71)
    Given no revision exists
    And revision 1 published the languages "en, es"
    And revision 2 published the languages "es"
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And recording the outcome fails with a database error
    When "editor@curiouslearning.org" rolls back to revision 1
    Then the publish should be refused with 503 "PUBLISH_NOT_RECORDED"
    And the error message should be "The files of revision 1 were put back, but the rollback could not be recorded. Roll back to revision 1 again to record it."
    And the error message should not mention "Publish again"
    And the error details should be:
      """
      { "revision": 3, "written": ["static/v2/languages/en.json", "static/v2/languages/es.json"], "indexWritten": true, "liveChanged": true }
      """
    And revision 3 should be "failed"
    And revision 3 should have recorded the same error details
    When "editor@curiouslearning.org" rolls back to revision 1 again, the database working again
    Then the rollback should answer revision 4, a rollback of 1, with the warnings:
      | langCode | message                                                                                |
      | en       | The language "en" is no longer in the CMS, but the rollback put it back for app users. |

  # Git Issue #182: the live revision can be rolled back to once a later attempt exists, since that attempt may have
  # left other files live. With nothing attempted after it, it is still refused.
  Scenario: After a publish that was not recorded, a rollback to the live revision puts its files back (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "en, es"
    And the CMS has the languages:
      | code | status | apps | title |
      | en   | active | ftm  | Newer |
      | es   | active | ftm  | Newer |
    And recording the outcome fails with a database error
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_NOT_RECORDED"
    And the bucket file "static/v2/index.json" should have revision 2
    When "editor@curiouslearning.org" rolls back to revision 1 again, the database working again
    Then the rollback should answer revision 3, a rollback of 1, without warnings
    And the bucket file "static/v2/languages/en.json" should be revision 1's stored file with revision 3
    And the bucket file "static/v2/languages/es.json" should be revision 1's stored file with revision 3
    And the bucket file "static/v2/index.json" should be revision 1's stored file with revision 3

  Scenario: After a rollback that was not recorded, a rollback to the live revision puts its files back (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "en"
    And revision 2 published the languages "en, es"
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
      | es   | active | ftm  |
    And recording the outcome fails with a database error
    When "editor@curiouslearning.org" rolls back to revision 1
    Then the publish should be refused with 503 "PUBLISH_NOT_RECORDED"
    When "editor@curiouslearning.org" rolls back to revision 2 again, the database working again
    Then the rollback should answer revision 4, a rollback of 2, without warnings
    And the bucket file "static/v2/languages/en.json" should be revision 2's stored file with revision 4
    And the bucket file "static/v2/index.json" should be revision 2's stored file with revision 4

  Scenario: After a publish that stopped part-way, a rollback to the live revision puts its files back (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "en, es"
    And the CMS has the languages:
      | code | status | apps | title |
      | en   | active | ftm  | Newer |
      | es   | active | ftm  | Newer |
    And the content bucket fails its 2nd write
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_WRITE_FAILED"
    And the bucket file "static/v2/languages/en.json" should have revision 2
    When "editor@curiouslearning.org" rolls back to revision 1 again, the database working again
    Then the rollback should answer revision 3, a rollback of 1, without warnings
    And the bucket file "static/v2/languages/en.json" should be revision 1's stored file with revision 3
    And the bucket file "static/v2/languages/es.json" should be revision 1's stored file with revision 3
    And the bucket file "static/v2/index.json" should be revision 1's stored file with revision 3

  Scenario: A language only the failed publish wrote stays in the bucket, unlisted, after the rollback (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "en"
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
      | es   | active | ftm  |
    And the content bucket fails its 3rd write
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_WRITE_FAILED"
    And the bucket file "static/v2/languages/es.json" should have revision 2
    When "editor@curiouslearning.org" rolls back to revision 1 again, the database working again
    Then the rollback should answer revision 3, a rollback of 1, without warnings
    And the bucket file "static/v2/languages/es.json" should have revision 2
    And the bucket file "static/v2/index.json" should be revision 1's stored file with revision 3

  Scenario: A rollback to the live revision takes over from an attempt past the 10-minute limit (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "es"
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And a publish by "admin@curiouslearning.org" has been running since 09:15
    When "editor@curiouslearning.org" rolls back to revision 1
    Then the rollback should answer revision 3, a rollback of 1, without warnings
    And revision 2 should have the error "PUBLISH_TIMED_OUT"
    And the one audit entry should be a "rollback" that succeeded with revision 3

  Scenario: A later attempt that wrote nothing also allows a rollback to the live revision (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "es"
    And the CMS has the languages:
      | code | status | apps |
      | es   | draft  | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 422 "NOTHING_TO_PUBLISH"
    And nothing should have been written
    When "editor@curiouslearning.org" rolls back to revision 1 again, the database working again
    Then the rollback should answer revision 3, a rollback of 1, with the warnings:
      | langCode | message                                                                            |
      | es       | The language "es" is draft in the CMS, but the rollback put it back for app users. |

  Scenario: A rollback to the live revision with nothing attempted after it is refused (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "es"
    And revision 2 published the languages "es"
    When "editor@curiouslearning.org" rolls back to revision 2
    Then the publish should be refused with 409 "ROLLBACK_TARGET_LIVE"
    And the error message should be "Revision 2 is already live, so there is nothing to roll back to."
    And nothing should have been written
    And there should be no revision 3

  Scenario: A rollback to the live revision while an attempt runs is refused as running (Git Issue #182)
    Given no revision exists
    And revision 1 published the languages "es"
    And a publish by "admin@curiouslearning.org" has been running since 09:25
    When "editor@curiouslearning.org" rolls back to revision 1
    Then the publish should be refused with 409 "PUBLISH_RUNNING"
    And nothing should have been written
    And there should be no revision 3

  # Rollback hardening (spec 036 T010): only v2 files of their own path are written back, from a set with one index.
  Scenario Outline: A stored file set that is not a v2 publish is refused and recorded, and nothing is written (spec 036 T010)
    Given no revision exists
    And revision 1 published the languages "en, es"
    And revision 2 published the languages "es"
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And revision 1's stored files <damage>
    When "editor@curiouslearning.org" rolls back to revision 1
    Then the publish should be refused with 422 "V2_INVALID_FILE"
    And the error details should name revision 3, the file "<file>" and the field "<field>"
    And nothing should have been written
    And revision 3 should be "failed"
    And revision 3 should have the error "V2_INVALID_FILE"

    Examples:
      | damage                                                  | file                                | field     |
      | also hold "static/packs/x/manifest.json"                | static/packs/x/manifest.json        | /         |
      | hold "static/v2/languages/es.json" for the language "en" | static/v2/languages/es.json         | /langCode |
      | have no index                                           | static/v2/index.json                | /         |
      | have two indexes                                        | static/v2/index.json                | /         |

  # #121 Story 7 (T020): after a rollback the manifests still pin what they pinned, so the preview warns that publishing
  # sends those pins again, naming each app whose pinned packs differ from the live (rolled-back) files. A row's
  # "enginePack" is the engine pack its apps now pin.

  Scenario: A rollback live with the same pins: no warning (#121 T020)
    Given no revision exists
    And revision 1 published the languages "es"
    And revision 2 is a rollback of revision 1
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    When the preview is asked for
    Then the preview should have no rollback warning

  Scenario: A rollback live with other pins: the warning names the app and its pack, and only the apps that differ (#121 T020)
    Given no revision exists
    And revision 1 published the languages "en, es"
    And revision 2 is a rollback of revision 1
    And the CMS has the languages:
      | code | status | apps | enginePack    |
      | en   | active | ftm  | engine-ftm    |
      | es   | active | ftm  | engine-ftm-12 |
    When the preview is asked for
    Then the preview should match:
      """
      { "comparedTo": { "number": 2, "rollbackOf": 1 },
        "rollbackWarning": {
          "code": "REPUBLISHES_CURRENT_PINS", "liveRevision": 2, "rollbackOf": 1,
          "message": "The live files come from a rollback to revision 1. Publishing now sends the manifests' current pins again.",
          "apps": [{ "langCode": "es", "appId": "ftm::es", "title": "Ftm",
                     "packs": [{ "kind": "engine", "live": { "id": "engine-ftm", "version": null },
                                 "pinned": { "id": "engine-ftm-12", "version": null } }] }],
          "appsTotal": 1 } }
      """

  Scenario: An ordinary publish live: no warning, whatever the pins (#121 T020)
    Given no revision exists
    And revision 1 published the languages "es"
    And the CMS has the languages:
      | code | status | apps | enginePack    |
      | es   | active | ftm  | engine-ftm-12 |
    When the preview is asked for
    Then the preview should have no rollback warning

  Scenario: The warning lists at most 200 apps, with the total (#121 T020)
    Given no revision exists
    And revision 1 published 201 languages
    And revision 2 is a rollback of revision 1
    And those 201 languages now pin the engine pack "engine-ftm-12"
    When the preview is asked for
    Then the rollback warning should list 200 apps of 201, the first for "l001"


  # #122: Publish tells the manifests feature which manifests it wrote, after the revision is recorded; a rollback does not.
  Scenario: A recorded publish reports the manifests it wrote and who published (#122 Story 4)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | manifest    |
      | en   | active | ftm  | m-en 3 qa   |
      | es   | active | ftm  | m-es 1 production |
    When "editor@curiouslearning.org" publishes
    Then the bucket file "static/v2/index.json" should have revision 1
    And the published manifests should have been reported as "en m-en v3, es m-es v1" by "editor@curiouslearning.org" at 09:30

  Scenario: A report that fails is logged; the publish stands (#122)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | manifest  |
      | en   | active | ftm  | m-en 3 qa |
    And reporting the published manifests fails with "database down"
    When "editor@curiouslearning.org" publishes
    Then the bucket file "static/v2/index.json" should have revision 1
    And the logger should have the error "the published manifests could not be moved to production" with "database down"

  Scenario: Without manifests, and on a rollback, nothing is reported (#122)
    Given no revision exists
    And revision 1 published the languages "en"
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then nothing should have been reported as published
    When "editor@curiouslearning.org" rolls back to revision 1
    Then nothing should have been reported as published

  Scenario: A publish records what each language was made from (Git Issue #58)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | uses                  |
      | en   | active | ftm  | en.word.b, en.word.a  |
      | es   | active | ftm  |                       |
    And the library records what is used
    When "editor@curiouslearning.org" publishes
    Then the library should have been asked for "en: en.word.a en.word.b" and "es:" by "editor@curiouslearning.org"
    And revision 1 should hold the provenance:
      | langCode | snapshotId | apps    | assets              |
      | en       | snap-en    | ftm::en | en.word.a en.word.b |
      | es       |            | ftm::es |                     |
    And the answer should have no warning and no provenance

  Scenario: A rollback has the provenance of the revision it put back (Git Issue #58)
    Given no revision exists
    And revision 1 published the languages "en", made from the snapshot "old"
    And revision 2 published the languages "en"
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
    And the library records what is used
    When "editor@curiouslearning.org" rolls back to revision 1
    Then revision 3 should hold the provenance:
      | langCode | snapshotId | apps    | assets |
      | en       | old        | ftm::en |        |
    And the library should not have been asked

  Scenario: A rollback to a revision from before the provenance has none, without a warning (Git Issue #58)
    Given no revision exists
    And revision 1 published the languages "en"
    And revision 2 published the languages "en"
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
    And the library records what is used
    When "editor@curiouslearning.org" rolls back to revision 1
    Then revision 3 should hold no provenance
    And the answer should have no warning and no provenance

  Scenario: A language whose provenance is not known is published, with a warning (Git Issue #58)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps     | uses      | unknown |
      | de   | active | ftm      | (none)    |         |
      | en   | active | ftm      | en.word.a |         |
      | es   | active | ftm      | es.word.a |         |
      | fr   | active | ftm, crw | fr.word.a | crw     |
    And the library records what is used, but fails for "es" with "database down"
    When "editor@curiouslearning.org" publishes
    Then the bucket file "static/v2/index.json" should have revision 1
    And revision 1 should hold the provenance:
      | langCode | snapshotId | apps    | assets    |
      | en       | snap-en    | ftm::en | en.word.a |
      | fr       | snap-fr    | ftm::fr | fr.word.a |
    And the answer should warn that provenance is missing for:
      | langCode | message                                                                                      |
      | de       | The language "de" was published, but what it was made from could not be recorded.            |
      | es       | The language "es" was published, but what it was made from could not be recorded.            |
      | fr       | The game "crw::fr" was published, but what it was made from could not be recorded.           |

  # Snapshots are never deleted and keep their language from being deleted, so only a recorded Publish may leave one.
  Scenario: A publish whose files cannot all be written leaves no snapshot behind (Git Issue #58)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | uses      |
      | en   | active | ftm  | en.word.a |
      | es   | active | ftm  | es.word.a |
    And the library records what is used
    And the content bucket fails its 3rd write
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_WRITE_FAILED"
    And the library should have kept no snapshot

  Scenario: A publish taken over before it is recorded leaves no snapshot behind (Git Issue #58)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | uses      |
      | en   | active | ftm  | en.word.a |
      | es   | active | ftm  | es.word.a |
    And the library records what is used
    And the publish is taken over after index.json is written
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 409 "PUBLISH_TAKEN_OVER"
    And the library should have kept no snapshot

  Scenario: A publish that cannot be recorded leaves no snapshot behind (Git Issue #58)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | uses      |
      | en   | active | ftm  | en.word.a |
      | es   | active | ftm  | es.word.a |
    And the library records what is used
    And recording the outcome fails with a database error
    When "editor@curiouslearning.org" publishes
    Then the publish should be refused with 503 "PUBLISH_NOT_RECORDED"
    And the library should have kept no snapshot

  Scenario: A snapshot that cannot be kept leaves its language out, with a warning; the publish stands (Git Issue #58)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | uses      |
      | en   | active | ftm  | en.word.a |
      | es   | active | ftm  | es.word.a |
    And the library records what is used
    And the library cannot keep the snapshot of "es"
    When "editor@curiouslearning.org" publishes
    Then the library should have kept the snapshot "snap-en"
    And revision 1 should hold the provenance:
      | langCode | snapshotId | apps    | assets    |
      | en       | snap-en    | ftm::en | en.word.a |
    And the answer should warn that provenance is missing for:
      | langCode | message                                                                           |
      | es       | The language "es" was published, but what it was made from could not be recorded. |

  Scenario: A refused publish asks the library for nothing (Git Issue #58)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps | uses      |
      | en   | active | ftm  | en.word.a |
    And the content bucket lacks "static/packs/lang-ftm-en/manifest.json"
    And the library records what is used
    When "editor@curiouslearning.org" publishes
    Then the library should not have been asked

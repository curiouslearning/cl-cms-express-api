Feature: Publishing v2 content through the API (spec 032, CLT-209)
  An editor with a session publishes; the files land in the content bucket and the revision is recorded. The seeded
  packs predate spec 028, so each scenario first makes a language publishable. The publish clock reads
  2026-11-20 09:30 UTC.

  Scenario: The first publish (AC13 first publish, AC1, AC2, AC4)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response header "Location" should be "/api/revisions/live"
    And the response should match:
      """
      { "number": 1, "state": "published", "startedBy": "editor@curiouslearning.org",
        "startedAt": "2026-11-20T09:30:00.000Z", "finishedAt": "2026-11-20T09:30:00.000Z",
        "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [], "rollbackOf": null }
      """
    And the content store should hold "static/v2/index.json" typed "application/json" with Cache-Control "public, max-age=60"
    And the content store should hold "static/v2/languages/es.json" typed "application/json" with Cache-Control "public, max-age=60"
    And the content store file "static/v2/index.json" should have revision 1
    And the content store file "static/v2/languages/es.json" should have revision 1

  Scenario: The next publish is the next number (AC13 normal publish, AC2)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I POST "/api/revisions"
    Then the response status should be 201
    And the response field "number" should equal 2
    And the content store file "static/v2/index.json" should have revision 2
    And the content store file "static/v2/languages/es.json" should have revision 2

  Scenario: A retired language leaves the index; its old file stays (AC5)
    Given the language "en" can be published with the app "ftm"
    And the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response field "summary.languageCount" should equal 2
    And the content store index should list the languages "en, es"
    When I POST "/api/languages/en/status" with:
      """
      { "status": "retired" }
      """
    And I POST "/api/revisions"
    Then the response status should be 201
    And the response field "summary.languageCount" should equal 1
    And the content store index should list the languages "es"
    And the content store file "static/v2/languages/en.json" should have revision 1
    And the content store file "static/v2/languages/es.json" should have revision 2

  Scenario: A missing pack manifest is refused and nothing is written (AC13 missing pack, AC3)
    Given the language "es" can be published with the app "ftm"
    And the pack manifest of the "es" "ftm" lang pack is missing from the content store
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 422
    And the error code should be "MISSING_FILES"
    And the error message should mention "Re-upload the pack in the Library"
    And the response field "error.details.missing.0.kind" should equal "lang-pack"
    And the response field "error.details.missing.0.langCode" should equal "es"
    And the response field "error.details.missing.0.appId" should equal "ftm::es"
    And the content store should hold no v2 file
    And revision 1 should be "failed"

  Scenario: A write failing part-way keeps the live index (AC13 partial write failure, AC6)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    Given the language "en" can be published with the app "ftm"
    And the content store fails its 2nd write
    When I POST "/api/revisions"
    Then the response status should be 503
    And the error code should be "PUBLISH_WRITE_FAILED"
    And the response field "error.details.liveChanged" should equal true
    And revision 2 should have recorded the error "PUBLISH_WRITE_FAILED" with the failed path "static/v2/languages/es.json" and the written files "static/v2/languages/en.json"
    And the content store file "static/v2/index.json" should have revision 1
    When I GET "/api/revisions/live"
    Then the response field "live.number" should equal 1

  Scenario: A failing CDN purge still publishes, with a warning (AC13 purger failure, AC7)
    Given the language "es" can be published with the app "ftm"
    And the CDN purger fails
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response field "warnings.0.code" should equal "CDN_PURGE_FAILED"
    When I GET "/api/revisions/live"
    Then the response field "live.warnings.0.code" should equal "CDN_PURGE_FAILED"

  Scenario: The CDN is asked to clear the index and the language files written (AC7)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the CDN purger should have been asked to clear:
      | path                        |
      | static/v2/index.json        |
      | static/v2/languages/es.json |

  Scenario: A running publish blocks another; the live status shows it (AC13 concurrent publish, AC9)
    Given the language "es" can be published with the app "ftm"
    And a publish started by "admin@curiouslearning.org" is running
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 409
    And the error code should be "PUBLISH_RUNNING"
    And the error message should mention "admin@curiouslearning.org"
    And the response field "error.details.releasesAt" should equal "2026-11-20T09:40:00.000Z"
    When I GET "/api/revisions/live"
    Then the response field "running.number" should equal 1
    And the response field "running.startedBy" should equal "admin@curiouslearning.org"
    And there should be no revision 2

  Scenario: A running publish older than 10 minutes does not block (AC9)
    Given the language "es" can be published with the app "ftm"
    And a publish started by "admin@curiouslearning.org" 11 minutes ago is running
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response field "number" should equal 2
    And revision 1 should be "failed"

  Scenario: Nothing to publish on the seeded data (AC13 nothing to publish, AC10)
    Given I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 422
    And the error code should be "NOTHING_TO_PUBLISH"
    And the content store should hold no v2 file

  Scenario: Anyone signed in sees the live revision after a publish (AC11)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I am signed in as a contributor
    And I GET "/api/revisions/live"
    Then the response status should be 200
    And the response should match:
      """
      { "live": { "number": 1, "state": "published", "startedBy": "editor@curiouslearning.org",
                  "startedAt": "2026-11-20T09:30:00.000Z", "finishedAt": "2026-11-20T09:30:00.000Z",
                  "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [], "rollbackOf": null },
        "running": null }
      """

  Scenario: The language file lists its asset set with sizes, and a missing recording informs but never blocks (CLT-130)
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I POST "/api/revisions"
    Then the response status should be 201
    And the content store file "static/v2/languages/en.json" should list 26 assets, the first { "key": "en.grapheme.a", "type": "grapheme", "size": 1000 }
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I POST "/api/revisions"
    Then the response status should be 201
    And the response field "number" should equal 2
    And the content store file "static/v2/languages/en.json" should list 26 assets, the first { "key": "en.grapheme.a", "type": "grapheme", "size": 0 }

Feature: Publishing v2 content through the API (spec 032, CLT-209)
  An editor with a session publishes; the files land in the content bucket and the revision is recorded. The seeded
  packs predate spec 028, so each scenario first makes a language publishable. The publish clock reads
  2026-11-20 09:30 UTC.

  Scenario: The first publish (AC13 first publish, AC1, AC2, AC4)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response header "Location" should be "/api/revisions/1"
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
    And the response field "warnings.0.message" should equal "The CDN cache could not be cleared. Apps may see the previous files until the cached copies expire."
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

  # #121 Story 2 (T018): Publish writes each language's file from its language manifest, with the versions it pins.
  # The start of each scenario made the language manifests from the app lists, pinning the versions the language can
  # be published with; a version uploaded later is not pinned.
  Scenario: A newer upload that is not pinned does not go out (#121 Story 2, scenario 1)
    Given the language "es" can be published with the app "ftm"
    And a new ready version of the "ftm" engine pack is uploaded as "newEngine"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store file "static/v2/languages/es.json" field "apps.0.packs.0.kind" should equal "engine"
    And the content store file "static/v2/languages/es.json" field "apps.0.packs.0.id" should not be the remembered "newEngine"

  Scenario: Moving the pin shows in the preview and the next Publish sends the pinned version (#121 Story 2, scenario 2)
    Given the language "es" can be published with the app "ftm"
    And the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    And I POST "/api/revisions"
    And a new ready version of the "ftm" engine pack is uploaded as "newEngine"
    And I GET "/api/game-manifests/language/es"
    And I remember the response field "id" as "es"
    And I send PUT "/api/game-manifests/{{es}}/entries/ftm/pins/engine" with the body { "itemId": "{{newEngine}}" }
    And the response status should be 200
    When I GET "/api/revisions/preview"
    Then the response field "changes" should be a list of 1 item
    And the response field "changes.0.langCode" should equal "es"
    And the response field "changes.0.apps.0.packs.0.kind" should equal "engine"
    And the response field "changes.0.apps.0.packs.0.to.version" should be one more than the response field "changes.0.apps.0.packs.0.from.version"
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store file "static/v2/languages/es.json" field "apps.0.packs.0.id" should be the remembered "newEngine"
    And the content store file "static/v2/languages/en.json" field "apps.0.packs.0.id" should not be the remembered "newEngine"

  Scenario: A game switched off is not in the file, and a language with no game to send leaves the index (#121 Story 2, scenarios 3 and 4)
    Given the language "es" can be published with the app "ftm"
    And the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    And I GET "/api/game-manifests/language/es"
    And I remember the response field "id" as "es"
    And I PATCH "/api/game-manifests/{{es}}/entries/ftm" with:
      """
      { "enabled": false }
      """
    And the response status should be 200
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store index should list the languages "en"
    And the content store should not hold "static/v2/languages/es.json"

  Scenario: A game whose pinned version no longer exists is a problem in the preview, and Publish sends the rest (#121 Story 2, scenario 5)
    Given the language "es" can be published with the app "ftm"
    And the language "en" can be published with the app "ftm"
    And a new ready version of the "ftm" engine pack is uploaded as "newEngine"
    And I am signed in as an editor
    And I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/engine" with the body { "itemId": "{{newEngine}}" }
    And the content item remembered as "newEngine" is gone
    When I GET "/api/revisions/preview"
    Then the response field "problems" should include an item matching:
      """
      { "langCode": "en", "appId": "ftm::en", "problem": { "code": "pinned-version-missing", "kind": "engine", "itemId": "{{newEngine}}" } }
      """
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store index should list the languages "es"

  Scenario: A study manifest is not published and does not change the language's file (#121 Story 2, scenarios 6 and 7)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    And I POST "/api/game-manifests" with:
      """
      { "purpose": "study", "langCode": "es", "name": "Study" }
      """
    And I remember the response field "id" as "study"
    And I POST "/api/game-manifests/{{study}}/entries" with:
      """
      { "appKey": "ftm" }
      """
    And I PATCH "/api/game-manifests/{{study}}/entries/ftm" with:
      """
      { "enabled": false, "title": "Study only" }
      """
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store file "static/v2/languages/es.json" field "schemaVersion" should equal 2
    And the content store file "static/v2/languages/es.json" field "apps.0.id" should equal "ftm::es"
    And the content store file "static/v2/languages/es.json" field "apps.0.title" should not equal "Study only"

  # #121 Story 7 (T019): a revision records the manifest (and its version) each language file was made from; a
  # rollback puts the files back, records the target's manifests, and leaves the manifests alone.
  Scenario: Each revision records its manifests; a rollback puts the files back and leaves the pins (#121 Story 7, scenarios 1 to 3)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    And I GET "/api/game-manifests/language/es"
    And I remember the response field "id" as "es"
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response field "manifests" should be a list of 1 item
    And the response field "manifests.0.langCode" should equal "es"
    And the response field "manifests.0.manifestId" should be the remembered "es"
    And the response field "manifests.0.version" should equal 1
    Given a new ready version of the "ftm" engine pack is uploaded as "newEngine"
    And I send PUT "/api/game-manifests/{{es}}/entries/ftm/pins/engine" with the body { "itemId": "{{newEngine}}" }
    When I POST "/api/revisions"
    Then the response field "number" should equal 2
    And the response field "manifests.0.version" should equal 2
    And the content store file "static/v2/languages/es.json" field "apps.0.packs.0.id" should be the remembered "newEngine"
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    And the response field "number" should equal 3
    And the response field "rollbackOf" should equal 1
    And the response field "manifests.0.version" should equal 1
    And the content store file "static/v2/languages/es.json" field "apps.0.packs.0.id" should not be the remembered "newEngine"
    When I GET "/api/revisions/3"
    Then the response field "manifests.0.manifestId" should be the remembered "es"
    When I GET "/api/game-manifests/language/es"
    Then the response field "version" should equal 2
    And the pinned "engine" version of the game "ftm" in the response should be the remembered "newEngine"
    When I GET "/api/revisions/preview"
    Then the response field "changes.0.langCode" should equal "es"
    And the response field "changes.0.apps.0.packs.0.kind" should equal "engine"
    And the response field "changes.0.apps.0.packs.0.to.version" should be one more than the response field "changes.0.apps.0.packs.0.from.version"

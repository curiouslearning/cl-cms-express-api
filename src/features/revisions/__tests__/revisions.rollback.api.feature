Feature: Rolling back to an earlier revision (spec 036, CLT-220)
  An editor in a browser session puts an earlier published revision's files back as a new revision, through the same
  check, write, purge and record steps as publish. The written files carry the new revision's number and time.
  Revision 1 publishes "es" with the app "ftm" under its default title; revision 2, the live one, renames the app.

  Background:
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I send PUT "/api/languages/es/apps/ftm/title" with the body { "title": "Alimenta al monstruo" }
    And I POST "/api/revisions"
    Then the response field "number" should equal 2

  Scenario: Rolling back writes the target's files again as a new revision (AC8, AC11, AC12 rollback normal)
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    And the response header "Location" should be "/api/revisions/3"
    And the response should match:
      """
      { "number": 3, "state": "published", "startedBy": "editor@curiouslearning.org", "rollbackOf": 1,
        "startedAt": "2026-11-20T09:30:00.000Z", "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [] }
      """
    And the content store file "static/v2/index.json" should have revision 3
    And the content store file "static/v2/languages/es.json" should have revision 3
    And the content store file "static/v2/languages/es.json" field "apps.0.title" should equal "Feed The Monster"
    And the CDN purger should have been asked to clear:
      | path                        |
      | static/v2/index.json        |
      | static/v2/languages/es.json |
    When I GET "/api/revisions/live"
    Then the response field "live.number" should equal 3
    And the response field "live.rollbackOf" should equal 1
    When I GET "/api/revisions/3?include=json"
    Then the response status should be 403
    When I GET "/api/revisions/3"
    Then the response field "files" should be a list of 2 items

  Scenario: The preview then compares against the rollback's files (AC5)
    When I POST "/api/revisions/1/rollback"
    And I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "comparedTo": { "number": 3, "rollbackOf": 1 }, "anythingToPublish": true,
        "changes": [{ "langCode": "es", "change": "changed",
                      "apps": [{ "appId": "ftm::es", "titleChange": { "from": "Feed The Monster", "to": "Alimenta al monstruo" } }] }] }
      """

  Scenario: A rollback to a rollback records the number it was asked for
    When I POST "/api/revisions/1/rollback"
    And I POST "/api/revisions/2/rollback"
    Then the response status should be 201
    And the response should match:
      """
      { "number": 4, "rollbackOf": 2 }
      """
    And the content store file "static/v2/languages/es.json" field "apps.0.title" should equal "Alimenta al monstruo"

  Scenario: A target whose pack is missing is refused, listing it, and the attempt is recorded (AC9, AC12 missing pack)
    Given the pack manifest of the "es" "ftm" lang pack is missing from the content store
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 422
    And the error code should be "MISSING_FILES"
    And the response field "error.details.missing.0.appId" should equal "ftm::es"
    And the response field "error.details.missing.0.langCode" should equal "es"
    And revision 3 should be "failed"
    And the content store file "static/v2/index.json" should have revision 2
    When I GET "/api/revisions/3"
    Then the response field "rollbackOf" should equal 1
    And the response field "error.code" should equal "MISSING_FILES"

  Scenario: The live revision cannot be the target (AC9, AC12 live target)
    When I POST "/api/revisions/2/rollback"
    Then the response status should be 409
    And the error code should be "ROLLBACK_TARGET_LIVE"
    And there should be no revision 3

  Scenario: After a publish that stopped part-way, the live revision can be the target (Git Issue #182)
    Given the content store fails its 2nd write
    When I POST "/api/revisions"
    Then the response status should be 503
    And the error code should be "PUBLISH_WRITE_FAILED"
    And the content store file "static/v2/languages/es.json" should have revision 3
    And the content store file "static/v2/index.json" should have revision 2
    When I POST "/api/revisions/2/rollback"
    Then the response status should be 201
    And the response should match:
      """
      { "number": 4, "state": "published", "rollbackOf": 2 }
      """
    And the content store file "static/v2/languages/es.json" should have revision 4
    And the content store file "static/v2/index.json" should have revision 4
    When I GET "/api/revisions/live"
    Then the response field "live.number" should equal 4

  Scenario: A failed revision cannot be the target (AC9)
    Given the pack manifest of the "es" "ftm" lang pack is missing from the content store
    When I POST "/api/revisions"
    Then revision 3 should be "failed"
    When I POST "/api/revisions/3/rollback"
    Then the response status should be 409
    And the error code should be "ROLLBACK_TARGET_NOT_PUBLISHED"
    And the response field "error.details.state" should equal "failed"
    And there should be no revision 4

  Scenario: A rollback while a publish is running is refused (AC9, AC12 during a running publish)
    Given a publish started by "admin@curiouslearning.org" is running
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 409
    And the error code should be "PUBLISH_RUNNING"
    And there should be no revision 4
    When I POST "/api/revisions/3/rollback"
    Then the response status should be 409
    And the error code should be "ROLLBACK_TARGET_NOT_PUBLISHED"
    And the response field "error.details.state" should equal "running"

  Scenario: A language retired since is restored, with a warning (AC10)
    When I POST "/api/languages/es/status" with:
      """
      { "status": "retired" }
      """
    And I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    And the response field "warnings.0.code" should equal "RESTORED_INACTIVE_LANGUAGE"
    And the response field "warnings.0.langCode" should equal "es"
    And the content store index should list the languages "es"
    When I GET "/api/revisions/live"
    Then the response field "live.warnings.0.code" should equal "RESTORED_INACTIVE_LANGUAGE"

  Scenario: A write failing part-way is answered and recorded as for a publish (AC8, shared path)
    Given the content store fails its 1st write
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 503
    And the error code should be "PUBLISH_WRITE_FAILED"
    And revision 3 should be "failed"
    And the content store file "static/v2/index.json" should have revision 2

  Scenario: A failing CDN purge still rolls back, with a warning (AC8, shared path)
    Given the CDN purger fails
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    And the response field "warnings.0.code" should equal "CDN_PURGE_FAILED"

  Scenario Outline: An unknown or malformed target is refused and nothing is recorded
    When I POST "<url>"
    Then the response status should be <status>
    And the error code should be "<code>"
    And there should be no revision 3

    Examples:
      | url                           | status | code             |
      | /api/revisions/9/rollback     | 404    | NOT_FOUND        |
      | /api/revisions/abc/rollback   | 400    | VALIDATION_ERROR |
      | /api/revisions/0/rollback     | 400    | VALIDATION_ERROR |

  # #121 Story 7 (T021): after a rollback the manifests keep their pins; the preview warns that publishing sends them
  # again, naming each app whose pins differ from the live files. After the Background, revision 3 ships a new engine
  # pin and revision 4 rolls back to revision 1.
  Scenario: The preview warns after a rollback, names the app, and stops once the pin is moved back (#121 Story 7, scenarios 4 and 5)
    Given I GET "/api/game-manifests/language/es"
    And I remember the response field "id" as "es"
    And I remember the pinned "engine" version of the game "ftm" in the response as "oldEngine"
    And a new ready version of the "ftm" engine pack is uploaded as "newEngine"
    And I send PUT "/api/game-manifests/{{es}}/entries/ftm/pins/engine" with the body { "itemId": "{{newEngine}}" }
    And I POST "/api/revisions"
    When I GET "/api/revisions/preview"
    Then the response field "rollbackWarning" should be absent
    When I POST "/api/revisions/1/rollback"
    And I GET "/api/revisions/preview"
    Then the response status should be 200
    And the response field "rollbackWarning.code" should equal "REPUBLISHES_CURRENT_PINS"
    And the response field "rollbackWarning.liveRevision" should equal 4
    And the response field "rollbackWarning.rollbackOf" should equal 1
    And the response field "rollbackWarning.message" should match "rollback to revision 1"
    And the response field "rollbackWarning.appsTotal" should equal 1
    And the response field "rollbackWarning.apps.0.langCode" should equal "es"
    And the response field "rollbackWarning.apps.0.appId" should equal "ftm::es"
    And the response field "rollbackWarning.apps.0.packs.0.kind" should equal "engine"
    And the response field "rollbackWarning.apps.0.packs.0.live.id" should be the remembered "oldEngine"
    And the response field "rollbackWarning.apps.0.packs.0.pinned.id" should be the remembered "newEngine"
    When I send PUT "/api/game-manifests/{{es}}/entries/ftm/pins/engine" with the body { "itemId": "{{oldEngine}}" }
    And I GET "/api/revisions/preview"
    Then the response field "rollbackWarning" should be absent

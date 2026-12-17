Feature: Publishing API
  As a CMS editor
  I want to see the delivery state, what changed since the last publish, and to rebuild and publish
  So that devices get vetted content on purpose

  Scenario: Delivery status has every field the delivery banner needs
    Given I am signed in as a contributor
    When I GET "/api/publishing"
    Then the response status should be 200
    And the response should match:
      """
      { "cms": { "backend": "mock", "artifacts": 42 }, "public": { "backend": "mock", "artifacts": 42 },
        "baseUrl": "https://cms-bucket.mock.invalid", "publicBaseUrl": "https://public-bucket.mock.invalid",
        "cdnEnabled": false, "lastPublishAt": "2026-09-20T17:00:00.000Z",
        "rebuild": { "state": "current", "running": false, "scheduled": false, "pendingReasons": [],
                     "requestId": 3, "completionId": 3, "error": null },
        "publish": { "state": "succeeded", "running": false, "intendedRevision": 3, "representedRevision": 3,
                     "runningRevision": null, "failedAt": null, "error": null } }
      """

  Scenario: What changed since the last publish
    Given I am signed in as a contributor
    When I GET "/api/publishing/changes"
    Then the response status should be 200
    And the response field "since" should equal "2026-09-20T17:00:00.000Z"
    And the response field "changes.uploaded" should be a list of 4 items
    And the response field "changes.manifests.0.name" should equal "English"
    And the response field "changes.languages.0.code" should equal "haitian-creole"

  Scenario: Promotions show up in the change report
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000002/promotion"
    And I GET "/api/publishing/changes"
    Then the response field "changes.promoted.0.label" should equal "engine ftm v2"
    And the response field "changes.demoted.0.label" should equal "engine ftm v1"

  Scenario: Requesting a rebuild of the CMS bucket
    Given I am signed in as an editor
    When I POST "/api/publishing/rebuild-requests" with:
      """
      { "mode": "full", "fresh": true }
      """
    Then the response status should be 202
    And the response header "Location" should be "/api/publishing"
    And the response should match:
      """
      { "state": "current", "mode": "full", "requestId": 4, "completionId": 4 }
      """
    When I GET "/api/publishing"
    Then the response field "publish.state" should equal "pending"

  Scenario: A rebuild request needs no body
    Given I am signed in as an admin
    When I POST "/api/publishing/rebuild-requests"
    Then the response status should be 202
    And the response field "mode" should equal "full"

  Scenario: Publishing is separate from rebuilding
    Given I am signed in as an editor
    When I POST "/api/publishing/rebuild-requests"
    And I POST "/api/publishing/publish-requests"
    Then the response status should be 202
    And the response header "Location" should be "/api/publishing"
    And the response should match:
      """
      { "state": "succeeded", "intendedRevision": 4, "representedRevision": 4 }
      """
    When I GET "/api/publishing"
    Then the response field "publish.state" should equal "succeeded"
    And the response field "daysSincePublish" should equal 0
    When I GET "/api/publishing/changes"
    Then the response field "changes.uploaded" should be a list of 0 items

  Scenario: A publish request with nothing new is still accepted
    Given I am signed in as an editor
    When I POST "/api/publishing/publish-requests"
    And I POST "/api/publishing/publish-requests"
    Then the response status should be 202

  Scenario Outline: Contributors cannot rebuild or publish
    Given I am signed in as a contributor
    When I POST "<path>"
    Then the response status should be 403

    Examples:
      | path                              |
      | /api/publishing/rebuild-requests  |
      | /api/publishing/publish-requests  |

  Scenario: An edit token cannot request a publish (spec 024, CLT-182)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/publishing/publish-requests"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I GET "/api/publishing"
    Then the response field "rebuild.requestId" should equal 3
    And the response field "publish.intendedRevision" should equal 3

  Scenario Outline: A bearer token cannot request a rebuild, but still reads the delivery state (spec 083)
    Given I use a bearer "<permission>" token owned by "admin@curiouslearning.org"
    When I POST "/api/publishing/rebuild-requests" with:
      """
      { "mode": "full", "fresh": true }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I GET "/api/publishing"
    Then the response status should be 200
    And the response field "rebuild.requestId" should equal 3
    When I GET "/api/publishing/changes"
    Then the response status should be 200

    Examples:
      | permission |
      | edit       |
      | upload     |

  Scenario: An editor with a real session can still publish (spec 024)
    Given I sign in with a session as an editor
    When I POST "/api/publishing/rebuild-requests"
    And I POST "/api/publishing/publish-requests"
    Then the response status should be 202
    And the response field "intendedRevision" should equal 4

  Scenario: An unknown rebuild mode is a validation error
    Given I am signed in as an editor
    When I POST "/api/publishing/rebuild-requests" with:
      """
      { "mode": "everything" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Manifests in the change report use null for "no language"
    Given I am signed in as an editor
    When I GET "/api/publishing/changes"
    Then the response list "changes.manifests" should have no "langCode" equal to ""

  # #121 T025: the delete row names ...005, which no manifest pins (...006 is pinned by the French language manifest).
  Scenario Outline: Editorial changes schedule a rebuild and leave changes unpublished
    Given I am signed in as an editor
    When I send <method> "<path>" with the body <body>
    Then the response status should be <status>
    When I GET "/api/publishing"
    Then the response field "rebuild.requestId" should equal 4
    And the response field "rebuild.mode" should equal "targeted"
    And the response field "publish.state" should equal "pending"

    Examples:
      | method | path                                                               | body                                                   | status |
      | PATCH  | /api/engines/ftm                                                   | {"orientation": "landscape"}                           | 200    |
      | POST   | /api/languages                                                     | {"code": "yo", "displayName": "Yoruba"}                | 201    |
      | PATCH  | /api/languages/fr                                                  | {"description": "Pilot"}                               | 200    |
      | DELETE | /api/languages/haitian-creole                                      | none                                                   | 204    |
      | POST   | /api/manifests                                                     | {"type": "other", "name": "Classroom trial"}           | 201    |
      | PATCH  | /api/manifests/a0000000-0000-4000-8000-000000000002                | {"description": "Main English set"}                    | 200    |
      | DELETE | /api/manifests/a0000000-0000-4000-8000-000000000004                | none                                                   | 204    |
      | PATCH  | /api/content-items/c0000000-0000-4000-8000-000000000005            | {"versionNotes": "Checked"}                            | 200    |
      | POST   | /api/content-items/c0000000-0000-4000-8000-000000000005/promotion  | none                                                   | 200    |
      | POST   | /api/content-items/c0000000-0000-4000-8000-000000000003/demotion   | none                                                   | 200    |
      | DELETE | /api/content-items/c0000000-0000-4000-8000-000000000005            | none                                                   | 204    |

  Scenario: Reading data does not schedule a rebuild
    Given I am signed in as an editor
    When I GET "/api/content-items"
    And I POST "/api/content-items/c0000000-0000-4000-8000-000000000003/demotion?dryRun=true"
    And I GET "/api/publishing"
    Then the response field "rebuild.requestId" should equal 3
    And the response field "publish.state" should equal "succeeded"

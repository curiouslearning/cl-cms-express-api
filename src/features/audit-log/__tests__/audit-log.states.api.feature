Feature: Every promote and move back leaves one audit entry (Git Issue #63 with #122)
  `buildCms` connects the manifests' state-change port to the audit log: a promote is recorded as `promote`, a move
  back as `demote`, each with its outcome (succeeded, refused or failed), who did it, the manifest's language and the
  manifest and version it was at, and the reason when it did not succeed. A bearer token refused on them is an entry
  too (#172), stored in the background, so the scenario reads the log until it is there. A Publish that moves manifests to Production
  is recorded once, as the Publish (its own entry); the move is not recorded again. The Background's two manifest
  writes are `change` entries (#118), so the scenarios read one kind at a time.

  Background:
    Given the language "en" can be published with the app "crwp:the-cat"
    And I am signed in as an editor
    When I POST "/api/game-manifests" with:
      """
      { "purpose": "study", "langCode": "en", "name": "Reading study" }
      """
    Then the response status should be 201
    And I remember the response field "id" as "study"
    When I POST "/api/game-manifests/{{study}}/entries" with:
      """
      { "appKey": "crwp:the-cat" }
      """
    Then the response status should be 201

  Scenario: A promote is recorded as succeeded, with who, the language and the manifest version
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    Then the response status should be 200
    Given I am signed in as an admin
    When I GET "/api/audit-log?kind=promote"
    Then the response field "total" should equal 1
    And the response field "items.0" should match:
      """
      { "kind": "promote", "outcome": "succeeded",
        "actor": { "userId": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org" },
        "revision": null, "rollbackOf": null, "languages": ["en"], "reason": null }
      """
    And the response field "items.0.manifests" should be a list of 1 item
    And the response field "items.0.manifests.0.manifestId" should be the remembered "study"
    And the response field "items.0.manifests.0.langCode" should equal "en"
    And the response field "items.0.manifests.0.version" should equal 2

  Scenario: A move back is recorded as a demote
    Given I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    When I POST "/api/game-manifests/{{study}}/demotion" with:
      """
      {}
      """
    Then the response status should be 200
    Given I am signed in as an admin
    When I GET "/api/audit-log?kind=demote"
    Then the response field "total" should equal 1
    And the response field "items.0" should match:
      """
      { "kind": "demote", "outcome": "succeeded", "languages": ["en"], "reason": null,
        "manifests": [{ "langCode": "en", "version": 2 }] }
      """

  Scenario: A refused promote is recorded as refused, with the code and message the editor got
    Given the library of "en" fails to list its assets
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    Then the response status should be 409
    Given I am signed in as an admin
    When I GET "/api/audit-log?kind=promote"
    Then the response field "total" should equal 1
    And the response field "items.0" should match:
      """
      { "kind": "promote", "outcome": "refused", "languages": ["en"], "manifests": [{ "langCode": "en", "version": 2 }],
        "reason": { "code": "CROSS_CHECK_FAILED" } }
      """

  Scenario: A bearer token refused on promote and on move back is recorded as refused, with its owner and no token (#172)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    Then the response status should be 403
    When I POST "/api/game-manifests/{{study}}/demotion" with:
      """
      {}
      """
    Then the response status should be 403
    Given I am not signed in
    And I am signed in as an admin
    When I GET "/api/audit-log?kind=promote" until the response field "total" equals 1
    And I GET "/api/audit-log?kind=promote"
    Then the response field "items.0" should match:
      """
      { "kind": "promote", "outcome": "refused", "actor": { "email": "admin@curiouslearning.org" },
        "revision": null, "rollbackOf": null, "languages": ["en"], "manifests": [{ "langCode": "en", "version": 2 }],
        "reason": { "code": "TOKEN_NOT_ALLOWED", "message": "This action requires a signed-in session" } }
      """
    And the response field "items.0.manifests.0.manifestId" should be the remembered "study"
    And the response body should not contain "crmcp_"
    When I GET "/api/audit-log?kind=demote" until the response field "total" equals 1
    And I GET "/api/audit-log?kind=demote"
    Then the response field "items.0" should match:
      """
      { "kind": "demote", "outcome": "refused", "languages": ["en"], "reason": { "code": "TOKEN_NOT_ALLOWED" } }
      """

  Scenario: A bearer token is refused on promote without waiting for the audit store (#172)
    Given the audit store never answers
    And I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    Then the response status should be 403

  Scenario: A Publish that moves a promoted language manifest to Production is recorded once, as the Publish
    Given the language manifest of "en" is in "development"
    When I GET "/api/game-manifests?purpose=language&language=en"
    Then I remember the response field "items.0.id" as "en"
    When I POST "/api/game-manifests/{{en}}/promotion" with:
      """
      {}
      """
    And I POST "/api/revisions"
    Then the response status should be 201
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "total" should equal 4
    When I GET "/api/audit-log?kind=change"
    Then the response field "total" should equal 2
    When I GET "/api/audit-log?kind=promote"
    Then the response field "total" should equal 1
    When I GET "/api/audit-log?kind=publish"
    Then the response field "total" should equal 1

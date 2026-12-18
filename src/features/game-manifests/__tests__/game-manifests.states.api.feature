Feature: Manifest states through HTTP: a live app never sees Development or QA (#122)
  A manifest is in Development, QA or Production. Editors with a session promote Development to QA (its file goes to the
  QA location, static/qa, which only a QA build of the parent app reads) and move QA back to Development. Only Publish
  reaches Production, and the live files (static/v2) are written only by Publish. On the mock data every language
  manifest the start-up made is in Production; English can be published with The Cat (Curious Reader).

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

  Scenario: Promoting writes the manifest's file under the QA location only, never the live files (Story 2, Story 3)
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    Then the response status should be 200
    And the response field "state" should equal "qa"
    And the response field "version" should equal 2
    And the content store should hold "static/qa/manifests/{{study}}.json" typed "application/json" with Cache-Control "no-cache"
    And the content store file "static/qa/manifests/{{study}}.json" field "langCode" should equal "en"
    And the content store file "static/qa/index.json" field "manifests.0.id" should be the remembered "study"
    And the content store should hold nothing under "static/v2/"
    When I PATCH "/api/game-manifests/{{study}}" with:
      """
      { "name": "Renamed" }
      """
    Then the response status should be 409
    And the error code should be "MANIFEST_IN_QA"
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      { "expectedVersion": 2 }
      """
    Then the response status should be 409
    And the error code should be "MANIFEST_NOT_IN_DEVELOPMENT"

  Scenario: Moving back removes the file from the QA location (Story 3)
    Given I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    When I POST "/api/game-manifests/{{study}}/demotion" with:
      """
      { "expectedVersion": 2 }
      """
    Then the response status should be 200
    And the response field "state" should equal "development"
    And the content store should not hold "static/qa/manifests/{{study}}.json"
    And the content store file "static/qa/index.json" field "manifests" should equal []
    When I POST "/api/game-manifests/{{study}}/demotion" with:
      """
      {}
      """
    Then the response status should be 409
    And the error code should be "MANIFEST_NOT_IN_QA"

  Scenario: A promote is refused while a game that would ship cannot pass its check (Story 3)
    Given the library of "en" fails to list its assets
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    Then the response status should be 409
    And the error code should be "CROSS_CHECK_FAILED"
    And the response field "error.details.games.0.appKey" should equal "crwp:the-cat"
    And the content store should hold nothing under "static/qa/"

  Scenario: The Apps tab cannot change a language manifest in QA (Story 3)
    Given the language manifest of "en" is in "qa"
    When I send PUT "/api/languages/en/apps/ftm/state" with the body { "state": "off" }
    Then the response status should be 409
    And the error code should be "MANIFEST_IN_QA"

  Scenario: A stale version is refused
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      { "expectedVersion": 1 }
      """
    Then the response status should be 409
    And the error code should be "MANIFEST_CHANGED"

  Scenario Outline: Promote and move back are for editors with a session: never a token (Story 3)
    Given I use a bearer "edit" token owned by "<owner>"
    When I POST "/api/game-manifests/{{study}}/<action>" with:
      """
      {}
      """
    Then the response status should be 403
    And the content store should hold nothing under "static/qa/"

    Examples:
      | owner                       | action    |
      | editor@curiouslearning.org  | promotion |
      | admin@curiouslearning.org   | promotion |
      | admin@curiouslearning.org   | demotion  |

  Scenario: A contributor cannot promote
    Given I am signed in as a contributor
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    Then the response status should be 403

  Scenario: A language manifest in Development never reaches the live files, whatever its games (hard requirement)
    Given the language "es" can be published with the app "ftm"
    And the language manifest of "es" is in "development"
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store index should list the languages "en"
    And the content store should not hold "static/v2/languages/es.json"

  Scenario: A language manifest in QA is published by Publish, and only by Publish (Story 4)
    Given the language "es" can be published with the app "ftm"
    And the language manifest of "es" is in "qa"
    Then the content store should hold nothing under "static/v2/"
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store index should list the languages "en, es"

  Scenario: Publishing a language manifest in QA makes it Production and takes its file out of QA (Story 4)
    Given the language manifest of "en" is in "development"
    And I sign in with a session as an editor
    When I GET "/api/game-manifests?purpose=language&language=en"
    Then I remember the response field "items.0.id" as "en"
    When I POST "/api/game-manifests/{{en}}/promotion" with:
      """
      {}
      """
    Then the response status should be 200
    And the content store should hold "static/qa/manifests/{{en}}.json" typed "application/json" with Cache-Control "no-cache"
    When I POST "/api/revisions"
    Then the response status should be 201
    And the content store index should list the languages "en"
    And the content store should not hold "static/qa/manifests/{{en}}.json"
    And the content store file "static/qa/index.json" field "manifests" should equal []
    When I GET "/api/game-manifests/{{en}}"
    Then the response field "state" should equal "production"

  Scenario: A study in QA is never published and stays in QA; a rollback changes no state (Story 4)
    Given I sign in with a session as an editor
    When I POST "/api/game-manifests/{{study}}/promotion" with:
      """
      {}
      """
    And I POST "/api/revisions"
    Then the response status should be 201
    And the content store should hold "static/qa/manifests/{{study}}.json" typed "application/json" with Cache-Control "no-cache"
    When I POST "/api/revisions"
    And I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    And I GET "/api/game-manifests/{{study}}"
    Then the response field "state" should equal "qa"

  Scenario Outline: Bad requests
    When I POST "<url>" with:
      """
      <body>
      """
    Then the response status should be <status>

    Examples:
      | url                                                                | body                       | status |
      | /api/game-manifests/{{study}}/promotion                            | { "state": "production" }  | 400    |
      | /api/game-manifests/{{study}}/promotion                            | { "expectedVersion": 0 }   | 400    |
      | /api/game-manifests/not-a-uuid/promotion                           | {}                         | 400    |
      | /api/game-manifests/0b5f7a8e-1c2d-4e3f-9a0b-1c2d3e4f5a6b/promotion | {}                         | 404    |
      | /api/game-manifests/0b5f7a8e-1c2d-4e3f-9a0b-1c2d3e4f5a6b/demotion  | {}                         | 404    |

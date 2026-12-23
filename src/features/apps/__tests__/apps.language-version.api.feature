Feature: Create a language version of a document from the library, through the API (Git Issue #55, R-57)
  An editor creates another language's version of a gameplay document: each reference is filled with the target
  language's item of the same library key, and the result is a pending draft that nothing serves until a person
  accepts it. The rules are in `apps.language-version.service.feature` and the match in
  `library.match.service.feature`; this suite checks the HTTP wiring with the real ports: the route, its guard, the
  status codes, and a match through the library's keys.

  Background:
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      {
        "name": "Syllable Game", "url": "https://syllables.example.org/",
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "1.0.0",
          "root": { "type": "object", "fields": [
            { "key": "title", "required": true, "node": { "type": "string" } },
            { "key": "syllables", "node": { "type": "array", "items": { "type": "reference", "to": ["syllable"] } } }
          ] }
        }
      }
      """
    Then the response status should be 201
    And I remember the response field "id" as "game"
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ka" }
      """
    And I remember the response field "id" as "ka"
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    When I POST "/api/syllables" with:
      """
      { "languageCode": "fr", "text": "ka" }
      """
    And I remember the response field "id" as "frka"
    When I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Level 1", "langCode": "en", "data": { "title": "One",
        "syllables": [ { "type": "syllable", "id": "{{ka}}" }, { "type": "syllable", "id": "{{ba}}" } ] } }
      """
    Then the response status should be 201
    And I remember the response field "id" as "level"

  Scenario: What the target library is missing is listed and counted, and nothing is stored
    When I POST "/api/apps/{{game}}/contents/{{level}}/language-version" with:
      """
      { "langCode": "fr" }
      """
    Then the response status should be 200
    And the response field "ready" should equal false
    And the response field "references" should equal 2
    And the response field "filled" should equal 1
    And the response field "missing" should equal [ { "path": "/syllables/1", "type": "syllable", "sourceId": "{{ba}}", "label": "ba" } ]
    And the response field "missingByType" should equal { "grapheme": 0, "word": 0, "sound": 0, "syllable": 1, "sentence": 0 }
    And the response field "content" should equal null
    And the audit log should hold no change "POST /api/apps/{id}/contents/{contentId}/language-version"
    When I GET "/api/apps/{{game}}/contents?lang=fr&proposed=true"
    Then the response should be a list of 0 items

  Scenario: Once the library has every item, the draft is stored with the target items, and the game is not served it
    When I POST "/api/syllables" with:
      """
      { "languageCode": "fr", "text": "ba" }
      """
    And I remember the response field "id" as "frba"
    When I POST "/api/apps/{{game}}/contents/{{level}}/language-version" with:
      """
      { "langCode": "fr" }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/apps/[0-9a-f-]{36}/contents/[0-9a-f-]{36}\?draft=true&schemaRevision=1$"
    And the response field "ready" should equal true
    And the response field "content.proposed" should equal true
    And the response field "content.langCode" should equal "fr"
    And the response field "content.version.draftStatus" should equal "pending"
    And the response field "content.version.source" should equal "generated"
    And the response field "content.data.syllables" should equal [ { "type": "syllable", "id": "{{frka}}" }, { "type": "syllable", "id": "{{frba}}" } ]
    And I remember the response field "content.id" as "french"
    And I remember the response field "content.version.id" as "draft"
    And the audit log should hold one change "POST /api/apps/{id}/contents/{contentId}/language-version" whose records include "{{level}}", "{{french}}", "{{draft}}"
    When I GET "/api/apps/{{game}}/contents/{{french}}?draft=true&schemaRevision=1"
    Then the response status should be 200
    And the response field "proposed" should equal true
    When I GET "/api/public/contents/{{french}}" without credentials
    Then the response status should be 409
    And the error code should be "CONTENT_VERSION_MISSING"

  Scenario: A dry run answers 200 and stores nothing
    When I POST "/api/apps/{{game}}/contents/{{level}}/language-version" with:
      """
      { "langCode": "fr", "dryRun": true, "choices": [ { "type": "syllable", "sourceId": "{{ba}}", "targetId": "{{frka}}" } ] }
      """
    Then the response status should be 200
    And the response field "ready" should equal true
    And the response field "dryRun" should equal true
    And the response field "content" should equal null
    And the audit log should hold no change "POST /api/apps/{id}/contents/{contentId}/language-version"

  Scenario: A contributor may not create a language version
    Given I am signed in as a contributor
    When I POST "/api/apps/{{game}}/contents/{{level}}/language-version" with:
      """
      { "langCode": "fr" }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario Outline: <case> answers <status>
    When I POST "<url>" with:
      """
      <body>
      """
    Then the response status should be <status>
    And the error code should be "<code>"

    Examples:
      | case                 | url                                                                                          | body                               | status | code             |
      | An unknown field     | /api/apps/{{game}}/contents/{{level}}/language-version                                       | { "langCode": "fr", "x": 1 }       | 400    | VALIDATION_ERROR |
      | An unknown app       | /api/apps/99999999-0000-4000-8000-000000000001/contents/{{level}}/language-version           | { "langCode": "fr" }               | 404    | NOT_FOUND        |
      | A malformed content  | /api/apps/{{game}}/contents/not-a-uuid/language-version                                      | { "langCode": "fr" }               | 400    | VALIDATION_ERROR |

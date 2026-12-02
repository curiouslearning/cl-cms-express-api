Feature: Revision history, preview and rollback through the API (spec 036, CLT-220)
  Anyone signed in reads the history, one revision and the preview; only admins read a revision's stored JSON. The
  seeded packs predate spec 028, so a scenario first makes a language publishable. The publish clock reads
  2026-11-20 09:30 UTC.

  Background:
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response header "Location" should be "/api/revisions/1"
    When I POST "/api/revisions"
    Then the response status should be 201
    Given the pack manifest of the "es" "ftm" lang pack is missing from the content store
    When I POST "/api/revisions"
    Then the response status should be 422

  Scenario: The history lists every revision newest first, with the total (AC6)
    Given I am signed in as a contributor
    When I GET "/api/revisions"
    Then the response status should be 200
    And the response should match:
      """
      { "total": 3, "limit": 50, "offset": 0,
        "items": [
          { "number": 3, "state": "failed", "startedBy": "editor@curiouslearning.org", "rollbackOf": null,
            "error": { "code": "MISSING_FILES" } },
          { "number": 2, "state": "published", "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [],
            "rollbackOf": null, "error": null },
          { "number": 1, "state": "published", "startedAt": "2026-11-20T09:30:00.000Z",
            "finishedAt": "2026-11-20T09:30:00.000Z", "rollbackOf": null, "error": null } ] }
      """
    And the response field "items.0.error.details" should be absent
    And the response field "items.0.files" should be absent

  Scenario: The history is read a page at a time (AC6, I11)
    When I GET "/api/revisions?limit=1&offset=1"
    Then the response status should be 200
    And the response should match:
      """
      { "total": 3, "limit": 1, "offset": 1, "items": [{ "number": 2 }] }
      """
    And the response field "items" should be a list of 1 item

  Scenario Outline: A page outside the limits is refused (I11)
    When I GET "/api/revisions?<query>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | query     |
      | limit=0   |
      | limit=201 |
      | offset=-1 |
      | limit=two |

  Scenario: One revision has its summary and its file list, without the JSON (AC7)
    Given I am signed in as a contributor
    When I GET "/api/revisions/1"
    Then the response status should be 200
    And the response should match:
      """
      { "number": 1, "state": "published", "summary": { "languageCount": 1, "appCount": 1 }, "rollbackOf": null,
        "error": null,
        "files": [{ "path": "static/v2/languages/es.json" }, { "path": "static/v2/index.json" }] }
      """
    And the response field "files" should be a list of 2 items
    And the response field "files.0.json" should be absent

  Scenario: An admin reads the stored JSON (AC7)
    Given I am signed in as an admin
    When I GET "/api/revisions/1?include=json"
    Then the response status should be 200
    And the response field "files.1.path" should equal "static/v2/index.json"
    And the response field "files.1.json.revision" should equal 1
    And the response field "files.0.json.langCode" should equal "es"

  Scenario: A failed revision keeps the files it generated, and shows its error without its internal details (AC7)
    When I GET "/api/revisions/3"
    Then the response status should be 200
    And the response field "error.code" should equal "MISSING_FILES"
    And the response field "error.details" should be absent
    And the response field "files" should be a list of 2 items

  Scenario Outline: Only an admin reads the stored JSON (AC7, I1)
    Given I am signed in as <who>
    When I GET "/api/revisions/1?include=json"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

    Examples:
      | who           |
      | an editor     |
      | a contributor |

  Scenario Outline: A malformed number or include is refused; an unknown number is not found
    When I GET "<url>"
    Then the response status should be <status>
    And the error code should be "<code>"

    Examples:
      | url                           | status | code             |
      | /api/revisions/abc            | 400    | VALIDATION_ERROR |
      | /api/revisions/0              | 400    | VALIDATION_ERROR |
      | /api/revisions/1.5            | 400    | VALIDATION_ERROR |
      | /api/revisions/1?include=xml  | 400    | VALIDATION_ERROR |
      | /api/revisions/9              | 404    | NOT_FOUND        |

  Scenario: An anonymous caller cannot read the history
    Given I am not signed in
    When I GET "/api/revisions"
    Then the response status should be 401

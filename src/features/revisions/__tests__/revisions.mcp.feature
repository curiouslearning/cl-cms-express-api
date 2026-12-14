Feature: Publish status read tool: revisions_get_status (spec 085, issue #85)
  The tool calls the revisions service the /api/revisions routes use: the live revision and the running publish
  (GET /api/revisions/live), the live revision's language files, and what a Publish now would change
  (GET /api/revisions/preview). People are shown by user id and role, never by email. It publishes nothing: Publish and
  rollback stay session-only REST routes.

  @tool:revisions_get_status
  Scenario: Any token sees it, read-only, and a publisher is described as id and role
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tools should include "revisions_get_status"
    And the listed tool "revisions_get_status" should be annotated read-only
    And the listed tool "revisions_get_status" should not be annotated destructive
    And the listed tool "revisions_get_status" should be annotated idempotent
    And the listed tool "revisions_get_status" description should include "who published it as user id and role"

  @tool:revisions_get_status
  Scenario: Before the first Publish nothing is live and the pending part is the REST preview
    Given an "upload" token owned by a "contributor"
    When I call the tool "revisions_get_status" with {}
    Then the result "live" equals null
    And the result "running" equals null
    And the result "pending" matches the REST response of GET "/api/revisions/preview"
    And the result "pendingError" equals null
    And the result "pending.comparedTo" equals null

  @tool:revisions_get_status
  Scenario: After a Publish the live revision, its publisher as id and role, and each live language
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    When I call the tool "revisions_get_status" with {}
    Then the result "live.number" equals 1
    And the result "live.rollbackOf" equals null
    And the result "live.finishedAt" is a string
    And the result "live.publishedBy" equals {"userId":"b1000000-0000-4000-8000-000000000001","role":"admin","active":true}
    And the result "live.summary" equals {"languageCount":1,"appCount":1}
    And the result "languages.0.langCode" equals "en"
    And the result "languages.0.live" equals {"revision":1,"appIds":["ftm::en"]}
    And the result "languages.0.pendingChange" equals null
    And the result "pending" matches the REST response of GET "/api/revisions/preview"
    And the result "pending.comparedTo" equals {"number":1,"rollbackOf":null}

  @tool:revisions_get_status
  Scenario: A newer language pack is a pending change of its language
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    And a new version of the "ftm" language pack of "en" is uploaded, remembered as "v3"
    When I call the tool "revisions_get_status" with {}
    Then the result "pending" matches the REST response of GET "/api/revisions/preview"
    And the result "languages.0.langCode" equals "en"
    And the result "languages.0.pendingChange" equals "changed"
    And the result "pending.changes.0.langCode" equals "en"

  @tool:revisions_get_status
  Scenario: One language: only its entry, its changes and its problems
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    And an admin publishes the language "fr" with the app "ftm"
    When I call the tool "revisions_get_status" with {}
    Then the result "languages" has 2 items
    When I call the tool "revisions_get_status" with {"language":" EN "}
    Then the result "languages" has 1 item
    And the result "languages.0.langCode" equals "en"
    And the result "live.number" equals 2

  @tool:revisions_get_status
  Scenario: An unknown language is NOT_FOUND with a next step; anything malformed is VALIDATION
    Given an "upload" token owned by a "contributor"
    When I call the tool "revisions_get_status" with {"language":"zz"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "languages_list"
    When I call the tool "revisions_get_status" with {"language":"no spaces"}
    Then the result is an error "VALIDATION"
    When I call the tool "revisions_get_status" with {"code":"en"}
    Then the result is an error "VALIDATION"

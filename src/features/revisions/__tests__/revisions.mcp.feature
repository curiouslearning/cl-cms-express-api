Feature: Publish status read tool: revisions_get_status (spec 085, issue #85)
  The tool calls the revisions service the /api/revisions routes use: the live revision and the running publish
  (GET /api/revisions/live), the live revision's language files, and what a Publish now would change
  (GET /api/revisions/preview). People are shown by user id and role, never by email. It publishes nothing: Publish and
  rollback stay session-only REST routes. Each list holds at most maxItems entries (default 50, at most 200), with a
  ...Total count and a ...Truncated flag (Git Issue #85 review).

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
    And the result "pending" without its caps matches the REST response of GET "/api/revisions/preview"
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
    And the result "languages.0.live" equals {"revision":1,"appIds":["ftm::en"],"appIdsTotal":1,"appIdsTruncated":false}
    And the result "languages.0.pendingChange" equals null
    And the result "pending" without its caps matches the REST response of GET "/api/revisions/preview"
    And the result "pending.comparedTo" equals {"number":1,"rollbackOf":null}

  @tool:revisions_get_status
  Scenario: A newer language pack, once pinned, is a pending change of its language (#121)
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    And a new version of the "ftm" language pack of "en" is uploaded, remembered as "v3"
    And the language manifest of "en" pins the "lang" version "v3" of "ftm"
    When I call the tool "revisions_get_status" with {}
    Then the result "pending" without its caps matches the REST response of GET "/api/revisions/preview"
    And the result "languages.0.langCode" equals "en"
    And the result "languages.0.pendingChange" equals "changed"
    And the result "pending.changes.0.langCode" equals "en"

  @tool:revisions_get_status
  Scenario: After a rollback the pending part warns that publishing sends the current pins again (#121 Story 7, scenario 4)
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    And a new version of the "ftm" language pack of "en" is uploaded, remembered as "v3"
    And the language manifest of "en" pins the "lang" version "v3" of "ftm"
    And an admin publishes the language "en" with the app "ftm"
    And an admin rolls back to revision 1
    When I call the tool "revisions_get_status" with {"maxItems":1}
    Then the result "pending.rollbackWarning.code" equals "REPUBLISHES_CURRENT_PINS"
    And the result "pending.rollbackWarning.liveRevision" equals 3
    And the result "pending.rollbackWarning.rollbackOf" equals 1
    And the result "pending.rollbackWarning.apps.0.appId" equals "ftm::en"
    And the result "pending.rollbackWarning.apps.0.packs.0.pinned.id" equals "{{v3}}"
    And the result "pending.rollbackWarning.appsTotal" equals 1
    And the result "pending.rollbackWarning.appsTruncated" equals false
    When I call the tool "revisions_get_status" with {"language":"fr"}
    Then the result has no "pending.rollbackWarning"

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
  Scenario: A known language that is not live and has nothing pending is one entry with nulls (Git Issue #85 review)
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    When I call the tool "revisions_get_status" with {"language":"haitian-creole"}
    Then the result "languages" equals [{"langCode":"haitian-creole","live":null,"pendingChange":null}]
    And the result "languagesTotal" equals 1
    And the result "pending.changes" has 0 items
    And the result "pending.comparedTo" equals {"number":1,"rollbackOf":null}

  @tool:revisions_get_status
  Scenario: Every list is capped at maxItems, with its total and a truncated flag
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    And an admin publishes the language "fr" with the app "ftm"
    And a new version of the "ftm" language pack of "en" is uploaded, remembered as "v-en"
    And a new version of the "ftm" language pack of "fr" is uploaded, remembered as "v-fr"
    And the language manifest of "en" pins the "lang" version "v-en" of "ftm"
    And the language manifest of "fr" pins the "lang" version "v-fr" of "ftm"
    When I call the tool "revisions_get_status" with {"maxItems":1}
    Then the result "languages" has 1 item
    And the result "languagesTotal" equals 2
    And the result "languagesTruncated" equals true
    And the result "languages.0.live.appIdsTotal" equals 1
    And the result "languages.0.live.appIdsTruncated" equals false
    And the result "pending.changes" has 1 item
    And the result "pending.changesTotal" equals 2
    And the result "pending.changesTruncated" equals true
    And the result "pending.changes.0.appsTotal" equals 1
    And the result "pending.changes.0.appsTruncated" equals false
    And the result "pending.changes.0.orderTruncated" equals false
    And the result "pending.problems" has at most 1 item, and "pending.problemsTruncated" says whether more exist
    When I call the tool "revisions_get_status" with {}
    Then the result "languagesTotal" equals 2
    And the result "languagesTruncated" equals false
    When I call the tool "revisions_get_status" with {"maxItems":201}
    Then the result is an error "VALIDATION"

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

Feature: Manifest read tools: game_manifests_list and game_manifests_get (#121)
  Any token reads manifests. People are shown as { userId, role, active }, never as an email; the start-up step's
  manifests were made by "system", which is no user, so they show null. Writes stay on REST (decided on 16 Dec 2026).

  @tool:game_manifests_list
  Scenario: An upload token lists every manifest, capped at maxItems, and by language
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tools should include "game_manifests_list"
    And the listed tool "game_manifests_list" should be annotated read-only
    When I call the tool "game_manifests_list" with {}
    Then the result "total" equals 5
    And the result "truncated" equals false
    And the result "items.0.langCode" equals "en"
    And the result "items.0.createdBy" equals null
    When I call the tool "game_manifests_list" with {"maxItems":2}
    Then the result "items" has 2 items
    And the result "total" equals 5
    And the result "truncated" equals true
    When I call the tool "game_manifests_list" with {"language":" SW ","purpose":"language"}
    Then the result "items" has 1 item
    And the result "items.0.langCode" equals "sw"

  @tool:game_manifests_list
  Scenario: A manifest a person made shows them as a user id and role, not an email
    Given an admin sends POST "/api/game-manifests" with {"purpose":"study","langCode":"en","name":"Study"}
    And an "upload" token owned by a "contributor"
    When I call the tool "game_manifests_list" with {"purpose":"study"}
    Then the result "items.0.createdBy.role" equals "admin"
    And the result "items.0.updatedBy.active" equals true
    And the result "items.0.createdBy.userId" is a string
    And the result has no "items.0.createdBy.email"
    And the result "items.0.name" equals "Study"

  @tool:game_manifests_list
  Scenario: Each manifest shows its state, and the list filters by it (#122)
    Given an admin sends POST "/api/game-manifests" with {"purpose":"study","langCode":"en","name":"Study"}
    And an "upload" token owned by a "contributor"
    When I call the tool "game_manifests_list" with {"state":"development"}
    Then the result "items" has 1 item
    And the result "items.0.state" equals "development"
    And the result "items.0.name" equals "Study"
    When I call the tool "game_manifests_list" with {"state":"production"}
    Then the result "total" equals 5
    And the result "items.0.state" equals "production"
    When I call the tool "game_manifests_get" with {"language":"en"}
    Then the result "state" equals "production"
    When I call the tool "game_manifests_list" with {"state":"live"}
    Then the result is an error "VALIDATION"

  @tool:game_manifests_get
  Scenario: A manifest is read by language or by id, its lists capped at maxItems
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tools should include "game_manifests_get"
    And the listed tool "game_manifests_get" should be annotated read-only
    When I call the tool "game_manifests_get" with {"language":"en"}
    Then the result "langCode" equals "en"
    And the result "purpose" equals "language"
    And the result "entries" has 2 items
    And the result "entriesTotal" equals 2
    And the result "entriesTruncated" equals false
    And the result "entries.0.appKey" equals "ftm"
    And I remember the result field "id" as "en"
    When I call the tool "game_manifests_get" with {"id":"{{en}}","maxItems":1}
    Then the result "langCode" equals "en"
    And the result "entries" has 1 item
    And the result "entriesTotal" equals 2
    And the result "entriesTruncated" equals true
    When I call the tool "game_manifests_get" with {"language":"en","includeChecks":true}
    Then the result "entries.0.check.status" is a string

  @tool:game_manifests_get
  Scenario: An unknown manifest or language is NOT_FOUND; both or neither of id and language is VALIDATION
    Given an "upload" token owned by a "contributor"
    When I call the tool "game_manifests_get" with {"id":"0b5f7a8e-1c2d-4e3f-9a0b-1c2d3e4f5a6b"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "game_manifests_get" with {"language":"zz"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "game_manifests_get" with {"id":"0b5f7a8e-1c2d-4e3f-9a0b-1c2d3e4f5a6b","language":"en"}
    Then the result is an error "VALIDATION"
    When I call the tool "game_manifests_get" with {}
    Then the result is an error "VALIDATION"
    When I call the tool "game_manifests_get" with {"id":"not-a-uuid"}
    Then the result is an error "VALIDATION"

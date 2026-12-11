Feature: Library snapshot read tools (spec 021, T016)
  Snapshots are immutable and named <language>-<day>.<n>. Their author's email is shown to editors only: an `edit`
  token sees it, an `upload` token does not.

  @tool:library_list_snapshots
  Scenario: The list equals GET /api/library/snapshots, with the author for an edit token
    Given an "edit" token owned by an "admin"
    And an admin sends POST "/api/library/snapshots" with {"languageCode":"en"}
    When I call the tool "library_list_snapshots" with {"language":"en"}
    Then the result "total" equals 1
    And the result "items.0.createdBy" equals "admin@curiouslearning.org"
    And the result "items.0.counts.grapheme" equals 26
    When I call the tool "library_list_snapshots" with {"language":"en","limit":1,"offset":1}
    Then the result "items" has 0 items
    And the result "total" equals 1

  @tool:library_list_snapshots
  Scenario: An upload token gets no author, a bad limit or language is VALIDATION
    Given an "upload" token owned by an "admin"
    And an admin sends POST "/api/library/snapshots" with {"languageCode":"en"}
    When I call the tool "library_list_snapshots" with {"language":"en"}
    Then the result "items.0.createdBy" equals null
    When I call the tool "library_list_snapshots" with {"language":"en","limit":201}
    Then the result is an error "VALIDATION"
    When I call the tool "library_list_snapshots" with {"language":"zz"}
    Then the result is an error "VALIDATION"

  @tool:library_get_snapshot
  Scenario: A snapshot by id or as the latest of a language
    Given an "edit" token owned by an "admin"
    And an admin sends POST "/api/library/snapshots" with {"languageCode":"en"}
    And I remember the REST response field "id" as "snap"
    When I call the tool "library_get_snapshot" with {"id":"{{snap}}"}
    Then the result "id" equals "{{snap}}"
    And the result "items" has 52 items
    And the result "items.0.key" is a string
    When I call the tool "library_get_snapshot" with {"latest":true,"language":"en"}
    Then the result "id" equals "{{snap}}"
    And the result "createdBy" equals "admin@curiouslearning.org"

  @tool:library_get_snapshot
  Scenario: The snapshot author is null for an upload token
    Given an "upload" token owned by an "admin"
    And an admin sends POST "/api/library/snapshots" with {"languageCode":"en"}
    When I call the tool "library_get_snapshot" with {"latest":true,"language":"en"}
    Then the result "createdBy" equals null

  @tool:library_get_snapshot
  Scenario: Neither or both ways of naming a snapshot, and a missing snapshot, are errors
    Given an "edit" token owned by an "admin"
    When I call the tool "library_get_snapshot" with {}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_snapshot" with {"id":"en-2026-01-01.1","latest":true,"language":"en"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_snapshot" with {"latest":true}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_snapshot" with {"latest":false,"language":"en"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_snapshot" with {"id":"en-2026-01-01.1"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_get_snapshot" with {"latest":true,"language":"en"}
    Then the result is an error "NOT_FOUND"

  @tool:library_list_snapshots
  @tool:library_get_snapshot
  Scenario: The author follows the token's permission, not its owner's role (spec 070)
    Given an "edit" token owned by a "contributor"
    And an admin sends POST "/api/library/snapshots" with {"languageCode":"en"}
    When I call the tool "library_list_snapshots" with {"language":"en"}
    Then the result "items.0.createdBy" equals "admin@curiouslearning.org"
    When I call the tool "library_get_snapshot" with {"latest":true,"language":"en"}
    Then the result "createdBy" equals "admin@curiouslearning.org"

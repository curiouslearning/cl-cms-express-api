Feature: library_create_snapshot (spec 021, T021)
  A snapshot freezes a language library. Asking again with nothing changed returns the latest one, flagged unchanged.
  Seed: English graphemes a-z with a phoneme each: 52 assets.

  @tool:library_create_snapshot
  Scenario: A snapshot is created, and asking again without a change returns the latest
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result "unchanged" equals false
    And the result "assetCount" equals 52
    And the result "items" has 52 items
    And the result "createdBy" is a string
    And the result "n" equals 1
    And I remember the result field "id" as "first"
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result "unchanged" equals true
    And the result "id" equals "{{first}}"
    When I call the tool "library_list_snapshots" with {"language":"en"}
    Then the result "total" equals 1

  @tool:library_create_snapshot
  Scenario: A change in the library makes the next snapshot a new one
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_snapshot" with {"language":"en"}
    And I remember the result field "id" as "first"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result "unchanged" equals false
    And the result "assetCount" equals 53
    And the result "n" equals 2
    When I call the tool "library_get_snapshot" with {"id":"{{first}}"}
    Then the result "assetCount" equals 52

  @tool:library_create_snapshot
  Scenario: An unknown language or a missing one is VALIDATION
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_snapshot" with {"language":"zz"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_create_snapshot" with {}
    Then the result is an error "VALIDATION"

  @tool:library_create_snapshot
  Scenario: An upload token cannot see or call it
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "library_create_snapshot"
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result is an error "FORBIDDEN"

  @tool:library_create_snapshot
  Scenario: A created snapshot is logged as a write
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_snapshot" with {"language":"en"}
    And I remember the result field "id" as "snap"
    Then the app should have logged 1 "mcp tool write" line with the snapshot id "{{snap}}" and no asset ids

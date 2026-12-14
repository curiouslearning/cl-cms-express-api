Feature: MCP tokens repository contract
  Every McpTokensRepository implementation (the mock and Postgres) behaves the same, starting from the fixtures.

  Background:
    Given an MCP tokens repository seeded with the fixtures

  Scenario: Tokens are listed by owner, then by creation
    Then the tokens should be "b0000000-0000-4000-8000-000000000002, b0000000-0000-4000-8000-000000000001"
    And the tokens of "editor@curiouslearning.org" should be "b0000000-0000-4000-8000-000000000001"
    And the tokens of "nobody@example.org" should be ""

  Scenario: Tokens created at the same moment keep their insertion order, also when one is replaced
    When I create the token "t-later" for "editor@curiouslearning.org" with hash "h-later" at "2026-10-13T01:02:03.456Z"
    And I create the token "t-early" for "editor@curiouslearning.org" with hash "h-early" at "2026-10-13T01:02:03.456Z"
    And I create the token "t-later" for "editor@curiouslearning.org" with hash "h-again" at "2026-10-13T01:02:03.456Z"
    Then the tokens of "editor@curiouslearning.org" should be "b0000000-0000-4000-8000-000000000001, t-later, t-early"
    And the hash "h-again" should find the token "t-later"
    And the token "t-later" should have been created at "2026-10-13T01:02:03.456Z"

  Scenario: Tokens are found by id and by hash
    Then the token "b0000000-0000-4000-8000-000000000001" should be named "Laptop uploader"
    And the token "nope" should not exist
    And the hash "mock-hash-2" should find the token "b0000000-0000-4000-8000-000000000002"
    And the hash "unknown" should find nothing

  Scenario: A second token with a stored hash is refused (spec 070)
    When I try to create the token "t-dup" for "admin@curiouslearning.org" with hash "mock-hash-1" at "2026-10-13T00:00:00.000Z"
    Then the store should refuse it as a conflict
    And the token "t-dup" should not exist
    And the hash "mock-hash-1" should find the token "b0000000-0000-4000-8000-000000000001"

  Scenario: A token keeps its end, and a token without one reads back null (spec 070)
    When I create the token "t-end" for "editor@curiouslearning.org" with hash "h-end" ending at "2027-03-01T00:00:00.000Z"
    Then the token "t-end" should end at "2027-03-01T00:00:00.000Z"
    When I create the token "t-none" for "editor@curiouslearning.org" with hash "h-none" at "2026-10-13T00:00:00.000Z"
    Then the token "t-none" should have no stored end

  Scenario: Inserting an existing id replaces that token
    When I create the token "b0000000-0000-4000-8000-000000000001" for "editor@curiouslearning.org" with hash "h-new" at "2026-06-01T10:00:00.000Z"
    Then the hash "h-new" should find the token "b0000000-0000-4000-8000-000000000001"
    And the hash "mock-hash-1" should find nothing
    And the tokens should be "b0000000-0000-4000-8000-000000000002, b0000000-0000-4000-8000-000000000001"

  Scenario: Deleting one token, and every token of an owner
    When I create the token "t-2" for "editor@curiouslearning.org" with hash "h-2" at "2026-10-13T00:00:00.000Z"
    And I delete the token "b0000000-0000-4000-8000-000000000002"
    Then the delete should report true
    When I delete the token "b0000000-0000-4000-8000-000000000002"
    Then the delete should report false
    When I delete every token of "editor@curiouslearning.org"
    Then 2 tokens should have been removed
    And the tokens should be ""
    When I delete every token of "editor@curiouslearning.org"
    Then 0 tokens should have been removed

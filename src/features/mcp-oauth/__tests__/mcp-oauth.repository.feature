Feature: MCP OAuth repository contract
  Every McpOAuthRepository implementation (the mock and Postgres) behaves the same, starting from the (empty) fixtures.

  Background:
    Given an MCP OAuth repository seeded with the fixtures

  Scenario: A registered client is found by id with its redirect URIs
    When I register the client "c-1" named "Claude" with the redirect URIs "https://claude.ai/api/mcp/auth_callback, http://localhost/cb"
    Then the client "c-1" should be named "Claude" with the redirect URIs "https://claude.ai/api/mcp/auth_callback, http://localhost/cb"
    And the client "c-2" should not exist

  Scenario: A client may have no name
    When I register the client "c-3" without a name
    Then the client "c-3" should have no name

  Scenario: A code is taken once
    Given the code "h-code" for the client "c-1" and the MCP token "t-1" expiring at "2026-11-13T10:05:00.000Z"
    When I take the code "h-code"
    Then the taken code should be for the client "c-1" and the MCP token "t-1" expiring at "2026-11-13T10:05:00.000Z"
    When I take the code "h-code"
    Then nothing should have been taken

  Scenario: Grants are found by their access and refresh hashes
    Given the grant "g-1" with access hash "a-1" and refresh hash "r-1"
    Then the access hash "a-1" should find the grant "g-1"
    And the refresh hash "r-1" should find the grant "g-1"
    And the access hash "r-1" should find no grant
    And the refresh hash "a-1" should find no grant

  Scenario: Rotation replaces both hashes and works once per refresh hash
    Given the grant "g-1" with access hash "a-1" and refresh hash "r-1"
    When I rotate the refresh hash "r-1" to access hash "a-2" and refresh hash "r-2" at "2026-11-13T11:00:00.000Z"
    Then the rotation should return the grant "g-1" updated at "2026-11-13T11:00:00.000Z"
    And the access hash "a-2" should find the grant "g-1"
    And the access hash "a-1" should find no grant
    And the refresh hash "r-1" should find no grant
    When I rotate the refresh hash "r-1" to access hash "a-3" and refresh hash "r-3" at "2026-11-13T11:01:00.000Z"
    Then the rotation should return nothing

  Scenario: Deleting a grant
    Given the grant "g-1" with access hash "a-1" and refresh hash "r-1"
    Then deleting the grant "g-1" should answer true
    And deleting the grant "g-1" should answer false
    And the access hash "a-1" should find no grant

  Scenario: Pruning removes only old registrations that never got a grant and that no code or grant names
    Given the client "c-old" registered at "2026-10-01T00:00:00.000Z"
    And the client "c-code" registered at "2026-10-01T00:00:00.000Z"
    And the client "c-grant" registered at "2026-10-01T00:00:00.000Z"
    And the client "c-used" registered at "2026-09-01T00:00:00.000Z"
    And the client "c-new" registered at "2026-11-13T00:00:00.000Z"
    And the code "h-1" for the client "c-code" and the MCP token "t-1" expiring at "2026-11-13T10:05:00.000Z"
    And the grant "g-1" of the client "c-grant"
    And the client "c-used" got its first grant at "2026-09-02T00:00:00.000Z"
    When I prune the clients registered before "2026-11-06T00:00:00.000Z"
    Then 1 client should have been pruned
    And the client "c-old" should not exist
    And the clients "c-code, c-grant, c-used, c-new" should exist

  Scenario: The first grant time is recorded once
    Given the client "c-1" registered at "2026-10-01T00:00:00.000Z"
    Then the client "c-1" should never have been granted
    When the client "c-1" got its first grant at "2026-10-02T00:00:00.000Z"
    And the client "c-1" got its first grant at "2026-10-05T00:00:00.000Z"
    Then the client "c-1" should have been first granted at "2026-10-02T00:00:00.000Z"

  Scenario: Purging removes only what has expired
    Given the code "h-old" for the client "c-1" and the MCP token "t-1" expiring at "2026-11-13T10:00:00.000Z"
    And the code "h-new" for the client "c-1" and the MCP token "t-1" expiring at "2026-11-13T10:10:00.000Z"
    And the grant "g-old" with access hash "a-old" and refresh hash "r-old" whose refresh expires at "2026-11-13T10:00:00.000Z"
    And the grant "g-new" with access hash "a-new" and refresh hash "r-new" whose refresh expires at "2026-12-13T10:00:00.000Z"
    When I purge what expired by "2026-11-13T10:00:00.000Z"
    Then 2 rows should have been purged
    And the refresh hash "r-new" should find the grant "g-new"
    And the refresh hash "r-old" should find no grant
    When I take the code "h-new"
    Then the taken code should be for the client "c-1" and the MCP token "t-1" expiring at "2026-11-13T10:10:00.000Z"
    When I take the code "h-old"
    Then nothing should have been taken

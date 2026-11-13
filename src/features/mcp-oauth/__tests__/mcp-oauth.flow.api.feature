Feature: Claude reaches the MCP endpoint with OAuth tokens bound to an MCP token
  The whole connector flow (spec 025): the 401 challenge points to the metadata, the access token acts exactly as the
  MCP token it is bound to, and revoking that MCP token in the CMS cuts Claude off.

  Scenario: An unauthenticated MCP request names the resource metadata in its challenge
    Given the server's public base is "https://cms.example.org"
    When Claude calls MCP "tools/list" without a token
    Then the response status should be 401
    And the response header "WWW-Authenticate" should be "Bearer realm=\"cl-cms-mcp\", resource_metadata=\"https://cms.example.org/.well-known/oauth-protected-resource/api/mcp\""

  Scenario: The full flow: register, paste the token, exchange, list the tools
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When Claude calls MCP "tools/list" with its access token
    Then the response status should be 200
    And the listed tools should include "languages_list" and "languages_create"

  Scenario: An upload MCP token gives Claude only what an upload token may call
    Given Claude is registered as "Claude"
    And "editor" holds an "upload" MCP token
    And Claude has connected with the MCP token
    When Claude calls MCP "tools/list" with its access token
    Then the listed tools should include "languages_list" but not "languages_create"

  Scenario: Deleting the MCP token on the Tokens page cuts Claude off
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When the editor deletes the MCP token in the CMS
    Then the response status should be 204
    When Claude calls MCP "tools/list" with its access token
    Then the response status should be 401
    And the response header "WWW-Authenticate" should contain "resource_metadata="
    When Claude refreshes
    Then the response status should be 400
    And the OAuth error should be "invalid_grant"

  Scenario: Removing the token's owner from the allowlist cuts Claude off
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When the token's owner is removed from the allowlist
    And Claude calls MCP "tools/list" with its access token
    Then the response status should be 401

  Scenario: After a refresh only the new access token works
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When Claude refreshes
    And Claude calls MCP "tools/list" with its access token
    Then the response status should be 200
    When Claude calls MCP "tools/list" with its previous access token
    Then the response status should be 401

  Scenario Outline: After Claude revokes its <which> token the access token is refused on /api/mcp; the MCP token still works
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When Claude revokes its <which> token
    Then the response status should be 200
    When Claude calls MCP "tools/list" with its access token
    Then the response status should be 401
    When Claude calls MCP "tools/list" with the MCP token
    Then the response status should be 200

    Examples:
      | which   |
      | refresh |
      | access  |

  Scenario: OAuth access tokens are refused on the REST API; MCP tokens keep working everywhere
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When Claude calls "/api/engines" with its access token
    Then the response status should be 401
    When Claude calls "/api/engines" with the MCP token
    Then the response status should be 200
    When Claude calls MCP "tools/list" with the MCP token
    Then the response status should be 200

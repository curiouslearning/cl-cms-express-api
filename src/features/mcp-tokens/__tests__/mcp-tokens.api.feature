Feature: MCP tokens API
  As a CMS user
  I want personal API tokens for the MCP upload endpoint
  So that my tools can upload on my behalf

  Scenario: Listing my own tokens
    Given I am signed in as an editor
    When I GET "/api/mcp-tokens"
    Then the response status should be 200
    And the response should be a list of 1 item
    And every item in the response list should have "ownerEmail" equal to "editor@curiouslearning.org"
    And the response list should not contain an item matching:
      """
      { "tokenHash": "mock-hash-1" }
      """

  Scenario: Admins can list every token
    Given I am signed in as an admin
    When I GET "/api/mcp-tokens?scope=all"
    Then the response status should be 200
    And the response should be a list of 2 items

  Scenario: Only admins can list every token
    Given I am signed in as an editor
    When I GET "/api/mcp-tokens?scope=all"
    Then the response status should be 403

  Scenario: Creating a token shows the raw value once
    Given I am signed in as an editor
    When I POST "/api/mcp-tokens" with:
      """
      { "name": "CI uploader", "permission": "edit" }
      """
    Then the response status should be 201
    And the response header "Cache-Control" should be "no-store"
    And the response should match:
      """
      { "name": "CI uploader", "permission": "edit", "ownerEmail": "editor@curiouslearning.org" }
      """
    When I GET "/api/mcp-tokens"
    Then the response should be a list of 2 items
    And the response list should not contain an item matching:
      """
      { "name": "CI uploader", "token": "" }
      """

  Scenario: Contributors may only create upload tokens
    Given I am signed in as a contributor
    When I POST "/api/mcp-tokens" with:
      """
      { "name": "Pipeline", "permission": "edit" }
      """
    Then the response status should be 403

  Scenario: Token names are required
    Given I am signed in as a contributor
    When I POST "/api/mcp-tokens" with:
      """
      { "name": "  ", "permission": "upload" }
      """
    Then the response status should be 400

  Scenario: Revoking my own token
    Given I am signed in as an editor
    When I DELETE "/api/mcp-tokens/b0000000-0000-4000-8000-000000000001"
    Then the response status should be 204
    When I GET "/api/mcp-tokens"
    Then the response should be a list of 0 items

  Scenario: Other people's tokens look like missing ones
    Given I am signed in as an editor
    When I DELETE "/api/mcp-tokens/b0000000-0000-4000-8000-000000000002"
    Then the response status should be 404

  Scenario: Admins can revoke anyone's token
    Given I am signed in as an admin
    When I DELETE "/api/mcp-tokens/b0000000-0000-4000-8000-000000000002"
    Then the response status should be 204

  Scenario: An edit token acts as a user on content routes
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I GET "/api/me"
    Then the response field "user.role" should equal "user"
    When I PATCH "/api/content-items/c0000000-0000-4000-8000-000000000005" with:
      """
      { "versionNotes": "Edited with a token" }
      """
    Then the response status should be 200

  Scenario: An upload token acts as a contributor whatever its owner's role
    Given I use a bearer "upload" token owned by "admin@curiouslearning.org"
    When I GET "/api/content-items"
    Then the response status should be 200
    When I PATCH "/api/content-items/c0000000-0000-4000-8000-000000000005" with:
      """
      { "versionNotes": "x" }
      """
    Then the response status should be 403

  Scenario: A token never exceeds its owner's current role
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    And "editor@curiouslearning.org" now has the role "contributor"
    When I GET "/api/me"
    Then the response field "user.role" should equal "contributor"

  Scenario Outline: Tokens cannot manage tokens or users
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I <method> "<path>"
    Then the response status should be 403
    And the error message should mention "requires a signed-in session"

    Examples:
      | method | path                                                       |
      | GET    | /api/mcp-tokens                                            |
      | POST   | /api/mcp-tokens                                            |
      | DELETE | /api/mcp-tokens/b0000000-0000-4000-8000-000000000001       |
      | GET    | /api/users                                                 |

  Scenario Outline: Invalid tokens answer 401
    Given I use the bearer credential "<token>"
    When I GET "/api/content-items"
    Then the response status should be 401
    And the error code should be "UNAUTHENTICATED"

    Examples:
      | token                                                    |
      | crmcp_000000000000000000000000000000000000000000000000   |
      | not-a-token                                              |

  Scenario: A token whose owner left the allowlist answers 401
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    And "editor@curiouslearning.org" is removed from the allowlist
    When I GET "/api/content-items"
    Then the response status should be 401

  Scenario: A bearer token takes precedence over a session cookie
    Given I sign in with a session as an admin
    And I use a bearer "upload" token owned by "admin@curiouslearning.org"
    When I GET "/api/users"
    Then the response status should be 403

  Scenario: A created token shows when it ends, 90 days later (spec 070)
    Given I am signed in as an editor
    When I POST "/api/mcp-tokens" with:
      """
      { "name": "CI uploader", "permission": "edit" }
      """
    Then the response status should be 201
    And the response field "expiresAt" should be 90 days after the response field "createdAt"
    When I GET "/api/mcp-tokens"
    Then every item in the response list should have an "expiresAt" 90 days after its "createdAt"

  Scenario: A token past its end answers 401 like an unknown one (spec 070)
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org" that ended 1 minute ago
    When I GET "/api/content-items"
    Then the response status should be 401
    And the error code should be "UNAUTHENTICATED"

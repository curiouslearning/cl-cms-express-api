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
